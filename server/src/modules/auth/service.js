import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { HttpError } from '../../middleware/validate.js';
import { transaction } from '../../db/transaction.js';
import { generateToken, hashToken, csrfToken } from './tokens.js';
import { publicUser } from '../users/dto.js';
import {
  passwordResetEmail,
  verificationEmail,
} from '../../integrations/mailer/templates.js';

const DAY = 86400000;
const invalidLink = () => new HttpError(400, 'INVALID_TOKEN', 'Invalid or expired link');
const invalidCredentials = () => new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');

/**
 * Checks whether a Prisma P2002 unique-constraint error targets `User.username`.
 * Supports both classic Prisma `meta.target` and `@prisma/adapter-pg` driver metadata.
 *
 * @param {object} error Prisma error with `code === 'P2002'`.
 * @returns {boolean} True when the violated unique constraint is `username`.
 */
function isUsernameConflict(error) {
  const candidates = [
    ...(Array.isArray(error?.meta?.target) ? error.meta.target : [error?.meta?.target]),
    ...(error?.meta?.driverAdapterError?.cause?.constraint?.fields ?? []),
    error?.meta?.driverAdapterError?.cause?.constraint?.index,
  ]
    .filter((entry) => typeof entry === 'string')
    .map((entry) => entry.toLowerCase());

  if (candidates.some((entry) => entry.includes('username'))) {
    return true;
  }

  return typeof error?.message === 'string' && /username/i.test(error.message);
}

export function createAuthService({ database, config, sendMail, now = () => new Date() }) {
  async function emailLink(user, purpose) {
    const token = generateToken();
    const reset = purpose === 'reset';
    await transaction(database, async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      await tx.emailToken.deleteMany({ where: { userId: user.id, purpose } });
      await tx.emailToken.create({ data: { userId: user.id, purpose, hash: hashToken(token), expiresAt: new Date(now().getTime() + (reset ? 3600000 : DAY)) } });
    });
    const url = new URL(reset ? '/reset-password' : '/verify-email', config.CLIENT_URL);
    url.searchParams.set('token', token);
    const emailPayload = reset
      ? passwordResetEmail({ url, name: user.name })
      : verificationEmail({ url, name: user.name });
    try {
      await sendMail({ to: user.email, ...emailPayload });
    } catch { throw new HttpError(503, 'EMAIL_UNAVAILABLE', 'Email delivery is temporarily unavailable; retry the email request'); }
  }
  async function issueSession(tx, user) {
    const expiresAt = new Date(now().getTime() + 7 * DAY);
    const session = await tx.authSession.create({
      data: { userId: user.id, expiresAt },
    });
    const token = jwt.sign({ sub: user.id }, config.JWT_SECRET, {
      jwtid: session.id,
      expiresIn: '7d',
      algorithm: 'HS256',
      issuer: 'typeflow',
      audience: 'typeflow-client',
    });
    return {
      token,
      user: publicUser(user),
      csrfToken: csrfToken(session.id, config.JWT_SECRET),
    };
  }
  async function consumeToken(token, purpose, apply) {
    return transaction(database, async tx => {
      const found = await tx.emailToken.findUnique({ where: { hash: hashToken(token) } });
      if (!found || found.purpose !== purpose || found.expiresAt <= now()) throw invalidLink();
      const result = await apply(tx, found.userId);
      const used = await tx.emailToken.deleteMany({ where: { hash: found.hash, expiresAt: { gt: now() } } });
      if (used.count !== 1) throw invalidLink();
      return result;
    });
  }
  return {
    /**
     * Creates a local student account with expanded registration fields and
     * dispatches a single-use email verification link.
     */
    async register({
      name,
      email,
      password,
      username,
      timezone = 'UTC',
      experienceLevel = 'beginner',
      targetWpm = 40,
      dailyGoalMinutes = 10,
    }) {
      const passwordHash = await bcrypt.hash(password, 10);
      let user;
      try {
        user = await database.user.create({
          data: {
            name,
            email,
            passwordHash,
            role: 'STUDENT',
            authProvider: 'local',
            username: username ?? null,
            timezone,
            experienceLevel,
            targetWpm,
            dailyGoalMinutes,
          },
        });
      } catch (error) {
        if (error.code === 'P2002') {
          if (isUsernameConflict(error)) {
            throw new HttpError(409, 'USERNAME_TAKEN', 'Username is already taken');
          }
          throw new HttpError(409, 'EMAIL_REGISTERED', 'Email already registered');
        }
        throw error;
      }
      await emailLink(user, 'verify');
      return { message: 'Check your email to verify your account' };
    },
    async verify({ email, token }) {
      let purpose = 'verify';
      try {
        await consumeToken(token, 'verify', async (tx, userId) => {
          const user = await tx.user.findUnique({ where: { id: userId } });
          if (!user || user.email !== email) throw invalidLink();
          return tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: now() } });
        });
      } catch (error) {
        if (error.code !== 'INVALID_TOKEN') throw error;
        purpose = 'email-change';
      }
      if (purpose === 'email-change') {
        await consumeToken(token, 'email-change', async (tx, userId) => {
          const user = await tx.user.findUnique({ where: { id: userId } });
          if (!user || user.pendingEmail !== email) throw invalidLink();
          try {
            await tx.user.update({
              where: { id: userId },
              data: { email, pendingEmail: null },
            });
          } catch (error) {
            if (error.code === 'P2002') {
              throw new HttpError(409, 'EMAIL_REGISTERED', 'Email already registered');
            }
            throw error;
          }
        });
      }
      return { message: 'Email verified. You can now log in.' };
    },
    async resend({ email }) {
      const user = await database.user.findUnique({ where: { email } });
      if (user?.isActive && !user.emailVerifiedAt) await emailLink(user, 'verify');
      return { message: 'If the account exists, a new email was sent' };
    },
    async login({ email, password }) {
      const found = await database.user.findUnique({ where: { email } });
      if (!found || !found.passwordHash || !await bcrypt.compare(password, found.passwordHash)) {
        throw invalidCredentials();
      }
      return transaction(database, async tx => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${found.id}::uuid FOR UPDATE`;
        const user = await tx.user.findUnique({ where: { id: found.id } });
        if (!user || user.passwordHash !== found.passwordHash) throw invalidCredentials();
        if (!user.isActive) throw new HttpError(403, 'ACCOUNT_INACTIVE', 'This account is deactivated');
        if (!user.emailVerifiedAt) throw new HttpError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email first');
        return issueSession(tx, user);
      });
    },
    /**
     * Authenticates or provisions a student via a verified Google OIDC identity.
     * Links to an existing local account ONLY when that account's email is already
     * verified, preventing pre-account-takeover of unverified registrations.
     */
    async loginWithGoogle({ googleId, email, name = null, emailVerified = false }) {
      if (!emailVerified || typeof googleId !== 'string' || !googleId.trim()) {
        throw new HttpError(403, 'OAUTH_EMAIL_UNVERIFIED', 'Google account email must be verified');
      }
      const normalizedEmail = email.trim().toLowerCase();

      return transaction(database, async (tx) => {
        const byGoogle = await tx.user.findUnique({ where: { googleId } });
        if (byGoogle) {
          await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${byGoogle.id}::uuid FOR UPDATE`;
          const user = await tx.user.findUnique({ where: { id: byGoogle.id } });
          if (!user || !user.isActive) {
            throw new HttpError(403, 'ACCOUNT_INACTIVE', 'This account is deactivated');
          }
          return issueSession(tx, user);
        }

        const byEmail = await tx.user.findUnique({ where: { email: normalizedEmail } });
        if (byEmail) {
          await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${byEmail.id}::uuid FOR UPDATE`;
          const existing = await tx.user.findUnique({ where: { id: byEmail.id } });
          if (!existing || !existing.isActive) {
            throw new HttpError(403, 'ACCOUNT_INACTIVE', 'This account is deactivated');
          }
          if (existing.googleId && existing.googleId !== googleId) {
            throw new HttpError(409, 'ACCOUNT_LINK_CONFLICT', 'This email is already linked to another Google account');
          }
          if (!existing.emailVerifiedAt) {
            throw new HttpError(
              409,
              'EMAIL_UNVERIFIED_CONFLICT',
              'Verify your existing email account before linking Google sign-in',
            );
          }
          const linked = await tx.user.update({
            where: { id: existing.id },
            data: {
              googleId,
              name: existing.name ?? name,
            },
          });
          return issueSession(tx, linked);
        }

        const created = await tx.user.create({
          data: {
            email: normalizedEmail,
            googleId,
            authProvider: 'google',
            passwordHash: null,
            role: 'STUDENT',
            emailVerifiedAt: now(),
            name,
          },
        });
        return issueSession(tx, created);
      });
    },
    async logout(sessionId) {
      await database.authSession.updateMany({ where: { id: sessionId }, data: { revokedAt: now() } });
      return { message: 'Logged out' };
    },
    async forgot({ email }) {
      const user = await database.user.findUnique({ where: { email } });
      if (user?.isActive) await emailLink(user, 'reset');
      return { message: 'If the account exists, a reset email was sent' };
    },
    async reset({ token, password }) {
      const passwordHash = await bcrypt.hash(password, 10);
      await consumeToken(token, 'reset', async (tx, userId) => {
        const user = await tx.user.findUnique({ where: { id: userId } });
        if (!user?.isActive) throw invalidLink();
        await tx.user.update({ where: { id: userId }, data: { passwordHash } });
        await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now() } });
      });
      return { message: 'Password updated. You can now log in.' };
    },
  };
}
