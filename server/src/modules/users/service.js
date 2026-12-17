import bcrypt from 'bcrypt';
import { HttpError } from '../../middleware/validate.js';
import { transaction } from '../../db/transaction.js';
import { publicUser } from './dto.js';
import { generateToken, hashToken } from '../auth/tokens.js';
import { recordAdminAudit } from '../admin/audit.js';
import { emailChangeEmail } from '../../integrations/mailer/templates.js';
import {
  executeAccountDeletionInTransaction,
  runRecoverableArtifactCleanup,
} from './deletion.js';

/** PostgreSQL advisory lock key serializing last-active-admin mutations. */
export const LAST_ADMIN_LOCK_ID = 721605;

/** Strip undefined values so partial profile/preference merges never overwrite omitted fields. */
function omitUndefined(record = {}) {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined),
  );
}

/**
 * Formats a persisted User row into the public admin-list DTO without exposing
 * credentials, tokens, or private learner logs.
 *
 * @param {object} user Persisted user row.
 * @param {number} activeAdminCount Total active admin accounts in the database.
 * @returns {object} Admin user summary matching `adminUserSchema`.
 */
export function toAdminUserDto(user, activeAdminCount) {
  const isAdmin = user.role === 'ADMIN';
  return {
    id: user.id,
    name: user.name?.trim() ? user.name.trim() : user.email,
    email: user.email,
    role: isAdmin ? 'admin' : 'student',
    isActive: Boolean(user.isActive),
    isLastActiveAdmin: isAdmin && Boolean(user.isActive) && activeAdminCount === 1,
  };
}

/**
 * Provisions one active, email-verified Admin account and writes a secret-free
 * audit entry in the same transaction. Existing accounts with the same email
 * are never modified; the unique-email conflict surfaces as EMAIL_REGISTERED.
 *
 * `actorAdminId` is null for bootstrap/CLI provisioning where no Admin session
 * exists, and the acting Admin's id for protected admin API requests.
 *
 * @param {object} database Prisma client or transaction-capable database handle.
 * @param {{
 *   email: string,
 *   password: string,
 *   name?: string|null,
 *   actorAdminId?: string|null,
 *   now?: () => Date,
 * }} input Validated provisioning input.
 * @returns {Promise<object>} Public user DTO for the created Admin.
 */
export async function provisionAdmin(
  database,
  {
    email,
    password,
    name = null,
    actorAdminId = null,
    now = () => new Date(),
  },
) {
  // Hash with the same bcrypt cost as account registration before opening the
  // transaction so slow password work never holds a database transaction open.
  const passwordHash = await bcrypt.hash(password, 10);
  const instant = now();

  return transaction(database, async (tx) => {
    let created;
    try {
      created = await tx.user.create({
        data: {
          email,
          passwordHash,
          name,
          role: 'ADMIN',
          isActive: true,
          emailVerifiedAt: instant,
        },
      });
    } catch (error) {
      // A unique-email violation rolls back without touching the existing row.
      if (error.code === 'P2002') {
        throw new HttpError(409, 'EMAIL_REGISTERED', 'Email already registered');
      }
      throw error;
    }

    await recordAdminAudit(tx, {
      adminId: actorAdminId,
      action: 'ADMIN_CREATED',
      targetType: 'User',
      targetId: created.id,
      details: { role: 'ADMIN' },
      createdAt: instant,
    });

    return publicUser(created);
  });
}

export function createUserService({
  database,
  config,
  sendMail,
  now = () => new Date(),
  cleanupArtifacts = null,
}) {
  return {
    /**
     * Merges a partial profile/preferences update without overwriting omitted fields.
     * Rejects empty updates defensively if called outside route schema parsing.
     */
    async update(userId, { preferences, ...fields } = {}) {
      const data = {
        ...omitUndefined(fields),
        ...omitUndefined(preferences),
      };
      if (Object.keys(data).length === 0) {
        throw new HttpError(400, 'INVALID_REQUEST', 'At least one profile field is required');
      }
      try {
        return publicUser(await database.user.update({ where: { id: userId }, data }));
      } catch (error) {
        if (error.code === 'P2002') {
          throw new HttpError(409, 'USERNAME_TAKEN', 'Username is already taken');
        }
        throw error;
      }
    },

    /**
     * Provisions a new verified active Admin account.
     * Requires an active Admin actor and writes an AdminAuditLog record without secrets.
     */
    async createAdmin(actorAdmin, { email, password, name = null }) {
      if (actorAdmin?.role !== 'ADMIN') {
        throw new HttpError(403, 'FORBIDDEN', 'Admin role required');
      }
      return provisionAdmin(database, {
        email,
        password,
        name,
        actorAdminId: actorAdmin.id,
        now,
      });
    },

    /**
     * Lists users for protected admin management with search and pagination.
     * Excludes passwords, session tokens, and private keystroke logs.
     *
     * @param {object} actorAdmin Authenticated admin user.
     * @param {{ search?: string, page?: number, pageSize?: number }} [filters]
     * @returns {Promise<{ items: object[], page: number, pageSize: number, totalItems: number, totalPages: number }>}
     */
    async listForAdmin(actorAdmin, { search = '', page = 1, pageSize = 20 } = {}) {
      if (actorAdmin?.role !== 'ADMIN') {
        throw new HttpError(403, 'FORBIDDEN', 'Admin role required');
      }

      const trimmedSearch = String(search).trim();
      const where = trimmedSearch
        ? {
            OR: [
              { email: { contains: trimmedSearch, mode: 'insensitive' } },
              { name: { contains: trimmedSearch, mode: 'insensitive' } },
            ],
          }
        : {};

      const [totalItems, activeAdminCount] = await Promise.all([
        database.user.count({ where }),
        database.user.count({ where: { role: 'ADMIN', isActive: true } }),
      ]);

      const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
      const safePage = Math.min(Math.max(1, page), totalPages);
      const rows = await database.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (safePage - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
        },
      });

      return {
        items: rows.map((row) => toAdminUserDto(row, activeAdminCount)),
        page: safePage,
        pageSize,
        totalItems,
        totalPages,
      };
    },

    /**
     * Revokes all active auth sessions for a target user and records an audit event.
     *
     * @param {object} actorAdmin Authenticated admin user.
     * @param {string} targetUserId Target user UUID.
     * @returns {Promise<{ id: string, revokedSessions: number }>}
     */
    async revokeUserSessions(actorAdmin, targetUserId) {
      if (actorAdmin?.role !== 'ADMIN') {
        throw new HttpError(403, 'FORBIDDEN', 'Admin role required');
      }
      const instant = now();

      return transaction(database, async (tx) => {
        const target = await tx.user.findUnique({ where: { id: targetUserId } });
        if (!target) {
          throw new HttpError(404, 'NOT_FOUND', 'Account not found');
        }

        const result = await tx.authSession.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: instant },
        });
        const revokedSessions = result?.count ?? 0;

        await recordAdminAudit(tx, {
          adminId: actorAdmin.id,
          action: 'USER_SESSIONS_REVOKED',
          targetType: 'User',
          targetId: target.id,
          details: { revokedSessions },
          createdAt: instant,
        });

        return { id: target.id, revokedSessions };
      });
    },

    /**
     * Deletes a user account via protected admin workflow.
     * Serializes against concurrent admin mutations via LAST_ADMIN_LOCK_ID so the
     * last active Admin cannot be deleted, anonymizes shared forum threads, and
     * records a minimal AdminAuditLog entry.
     *
     * @param {object} actorAdmin Authenticated admin user.
     * @param {string} targetUserId Target user UUID.
     * @returns {Promise<{ id: string, deleted: true }>}
     */
    async deleteUserByAdmin(actorAdmin, targetUserId) {
      if (actorAdmin?.role !== 'ADMIN') {
        throw new HttpError(403, 'FORBIDDEN', 'Admin role required');
      }
      const instant = now();

      const { artifactManifest } = await transaction(database, async (tx) => {
        if (typeof tx.$executeRaw === 'function') {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LAST_ADMIN_LOCK_ID})`;
        }

        const target = await tx.user.findUnique({ where: { id: targetUserId } });
        if (!target) {
          throw new HttpError(404, 'NOT_FOUND', 'Account not found');
        }

        if (target.role === 'ADMIN' && target.isActive) {
          const otherActiveAdmins = await tx.user.count({
            where: { role: 'ADMIN', isActive: true, id: { not: target.id } },
          });
          if (otherActiveAdmins === 0) {
            throw new HttpError(
              409,
              'LAST_ADMIN',
              'Create another active admin before deleting this account',
            );
          }
        }

        return executeAccountDeletionInTransaction(tx, {
          targetUserId: target.id,
          targetRole: target.role,
          instant,
          actorAdminId: actorAdmin.id,
        });
      });

      // Perform external private-cache cleanup outside the database transaction.
      await runRecoverableArtifactCleanup({
        database,
        artifactManifest,
        artifactDir: config?.ARTIFACT_DIR ?? null,
        cleanupArtifacts,
        now,
      });

      return { id: targetUserId, deleted: true };
    },

    /**
     * Deactivates a user account and revokes all active auth sessions atomically.
     * Serializes against concurrent admin deletions/deactivations via LAST_ADMIN_LOCK_ID
     * so the last active Admin can never be deactivated.
     */
    async deactivateUser(actorAdmin, targetUserId) {
      if (actorAdmin?.role !== 'ADMIN') {
        throw new HttpError(403, 'FORBIDDEN', 'Admin role required');
      }
      const instant = now();

      return transaction(database, async (tx) => {
        if (typeof tx.$executeRaw === 'function') {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LAST_ADMIN_LOCK_ID})`;
        }

        const target = await tx.user.findUnique({ where: { id: targetUserId } });
        if (!target) {
          throw new HttpError(404, 'NOT_FOUND', 'Account not found');
        }

        if (target.role === 'ADMIN' && target.isActive) {
          const otherActiveAdmins = await tx.user.count({
            where: { role: 'ADMIN', isActive: true, id: { not: target.id } },
          });
          if (otherActiveAdmins === 0) {
            throw new HttpError(
              409,
              'LAST_ADMIN',
              'Create another active admin before deactivating this account',
            );
          }
        }

        const updated = await tx.user.update({
          where: { id: target.id },
          data: { isActive: false },
        });

        await tx.authSession.updateMany({
          where: { userId: target.id, revokedAt: null },
          data: { revokedAt: instant },
        });

        await recordAdminAudit(tx, {
          adminId: actorAdmin.id,
          action: 'USER_DEACTIVATED',
          targetType: 'User',
          targetId: target.id,
          details: { previousRole: target.role },
          createdAt: instant,
        });

        return publicUser(updated);
      });
    },
    async changePassword(user, input) {
      if (!user.passwordHash) {
        throw new HttpError(400, 'PASSWORD_NOT_SET', 'Password login is not enabled for this account');
      }
      if (!await bcrypt.compare(input.currentPassword, user.passwordHash)) throw new HttpError(400, 'INVALID_PASSWORD', 'Current password is incorrect');
      const passwordHash = await bcrypt.hash(input.newPassword, 10);
      await transaction(database, async tx => {
        const changed = await tx.user.updateMany({ where: { id: user.id, passwordHash: user.passwordHash }, data: { passwordHash } });
        if (changed.count !== 1) throw new HttpError(409, 'ACCOUNT_CHANGED', 'Please sign in again');
        await tx.authSession.updateMany({ where: { userId: user.id }, data: { revokedAt: now() } });
        await tx.emailToken.deleteMany({ where: { userId: user.id, purpose: 'reset' } });
      });
      return { message: 'Password updated. Please sign in again.' };
    },
    async requestEmailChange(user, input) {
      if (!user.passwordHash) {
        throw new HttpError(400, 'PASSWORD_NOT_SET', 'Email change requires a local password');
      }
      if (!await bcrypt.compare(input.currentPassword, user.passwordHash)) {
        throw new HttpError(400, 'INVALID_PASSWORD', 'Current password is incorrect');
      }
      if (input.newEmail === user.email) {
        throw new HttpError(400, 'EMAIL_SAME', 'Use a different email address');
      }
      const token = generateToken();
      await transaction(database, async tx => {
        const duplicate = await tx.user.findFirst({ where: { OR: [{ email: input.newEmail }, { pendingEmail: input.newEmail }], id: { not: user.id } } });
        if (duplicate) throw new HttpError(409, 'EMAIL_REGISTERED', 'Email already registered');
        await tx.user.update({ where: { id: user.id }, data: { pendingEmail: input.newEmail } });
        await tx.emailToken.deleteMany({ where: { userId: user.id, purpose: 'email-change' } });
        await tx.emailToken.create({ data: { userId: user.id, purpose: 'email-change', hash: hashToken(token), expiresAt: new Date(now().getTime() + 86400000) } });
      });
      const url = new URL('/verify-email', config.CLIENT_URL);
      url.searchParams.set('token', token);
      const emailPayload = emailChangeEmail({ url, name: user.name });
      try {
        await sendMail({ to: input.newEmail, ...emailPayload });
      } catch {
        throw new HttpError(503, 'EMAIL_UNAVAILABLE', 'Email delivery is temporarily unavailable');
      }
      return { message: 'Check the new email address to confirm the change' };
    },
    /**
     * Deletes an account and its private data atomically, preserving only anonymous
     * forum thread structure needed to retain posts from other contributors and
     * pseudonymizing audit records (SRS §10.4). External artifact cleanup runs
     * outside the database transaction with durable retry on failure.
     * A wrong password, changed account, or last active Admin is rejected before deletion.
     */
    async remove(user, { password, confirmEmail } = {}) {
      if (user.passwordHash) {
        if (!password || !await bcrypt.compare(password, user.passwordHash)) {
          throw new HttpError(400, 'INVALID_PASSWORD', 'Password is incorrect');
        }
      } else if (confirmEmail !== undefined && confirmEmail !== user.email) {
        throw new HttpError(400, 'INVALID_CONFIRMATION', 'Confirmation email does not match this account');
      }
      const instant = now();
      const { artifactManifest } = await transaction(database, async (tx) => {
        if (typeof tx.$executeRaw === 'function') {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LAST_ADMIN_LOCK_ID})`;
        }
        const current = await tx.user.findUnique({ where: { id: user.id } });
        if (!current || current.passwordHash !== user.passwordHash) {
          throw new HttpError(409, 'ACCOUNT_CHANGED', 'Please sign in again');
        }
        if (
          current.role === 'ADMIN'
          && await tx.user.count({
            where: { role: 'ADMIN', isActive: true, id: { not: user.id } },
          }) === 0
        ) {
          throw new HttpError(
            400,
            'LAST_ADMIN',
            'Create another active admin before deleting this account',
          );
        }

        return executeAccountDeletionInTransaction(tx, {
          targetUserId: user.id,
          targetRole: current.role,
          instant,
          actorAdminId: null,
        });
      });

      await runRecoverableArtifactCleanup({
        database,
        artifactManifest,
        artifactDir: config?.ARTIFACT_DIR ?? null,
        cleanupArtifacts,
        now,
      });

      return { message: 'Account and personal data deleted' };
    },
  };
}
