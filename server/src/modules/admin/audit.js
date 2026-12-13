/**
 * Minimal reusable AdminAuditLog helper for protected admin mutations (BE-21, BE-22, SYS-45, SYS-48).
 *
 * Strips any accidental secret-like keys from audit details before persistence so
 * passwords, tokens, cookies, and private learner logs are never written to audit records,
 * and pseudonymizes audit rows when a referenced user account is deleted (SRS §10.4).
 */

import { createHash } from 'node:crypto';

const FORBIDDEN_DETAIL_KEYS = new Set([
  'password',
  'passwordHash',
  'token',
  'cookie',
  'secret',
  'jwt',
  'csrfToken',
  'events',
  'keystrokes',
]);

const DELETED_USER_PII_KEYS = new Set([
  'email',
  'pendingEmail',
  'name',
  'displayName',
  'userId',
  'reporterId',
  'targetEmail',
  'targetName',
]);

/**
 * Computes a one-way, non-PII pseudonym for a deleted user UUID so retained
 * audit action metadata cannot be linked back to a deleted person's identifier.
 *
 * @param {string} userId Original user UUID.
 * @returns {string} Deterministic pseudonym (`deleted:<16-hex>`).
 */
export function pseudonymizeDeletedUserId(userId) {
  const digest = createHash('sha256')
    .update(`typeflow-deleted-user-v1:${String(userId)}`)
    .digest('hex')
    .slice(0, 16);
  return `deleted:${digest}`;
}

/**
 * Strips both secret and personal-identifier keys from an audit details payload
 * when pseudonymizing records for a deleted user.
 *
 * @param {object|null|undefined} details Existing audit details JSON.
 * @returns {object} Sanitized non-PII metadata object.
 */
function stripDeletedUserDetails(details) {
  const base = sanitizeAuditDetails(details) ?? {};
  const cleaned = {};
  for (const [key, value] of Object.entries(base)) {
    if (DELETED_USER_PII_KEYS.has(key)) {
      continue;
    }
    cleaned[key] = value;
  }
  cleaned.pseudonymized = true;
  return cleaned;
}

/**
 * Pseudonymizes all AdminAuditLog rows whose targetId matches a deleted user,
 * preserving only non-content action metadata (SRS §10.4).
 *
 * @param {object} tx Prisma transaction client.
 * @param {string} userId User UUID being deleted.
 * @returns {Promise<{ pseudonym: string, updatedCount: number }>}
 */
export async function pseudonymizeAuditLogsForDeletedUser(tx, userId) {
  const pseudonym = pseudonymizeDeletedUserId(userId);
  if (typeof tx?.adminAuditLog?.findMany !== 'function') {
    return { pseudonym, updatedCount: 0 };
  }

  const rows = await tx.adminAuditLog.findMany({
    where: { targetId: userId },
    select: { id: true, details: true },
  });

  for (const row of rows) {
    await tx.adminAuditLog.update({
      where: { id: row.id },
      data: {
        targetId: pseudonym,
        details: stripDeletedUserDetails(row.details),
      },
    });
  }

  return { pseudonym, updatedCount: rows.length };
}

/**
 * Removes forbidden secret or private-log keys from an audit details object.
 *
 * @param {object|null|undefined} details Arbitrary metadata object.
 * @returns {object|null} Sanitized shallow copy safe for AdminAuditLog.details.
 */
export function sanitizeAuditDetails(details) {
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    return null;
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(details)) {
    if (FORBIDDEN_DETAIL_KEYS.has(key) || value === undefined) {
      continue;
    }
    sanitized[key] = value;
  }

  return sanitized;
}

/**
 * Records a minimal AdminAuditLog entry when the database/transaction exposes
 * `adminAuditLog.create`.
 *
 * @param {object} tx Prisma client or transaction handle.
 * @param {{
 *   adminId: string|null,
 *   action: string,
 *   targetType?: string|null,
 *   targetId?: string|null,
 *   details?: object|null,
 *   createdAt?: Date,
 * }} entry Audit record payload.
 * @returns {Promise<object|null>} Created audit row, or null when unavailable in minimal mocks.
 */
export async function recordAdminAudit(
  tx,
  {
    adminId,
    action,
    targetType = null,
    targetId = null,
    details = null,
    createdAt = new Date(),
  },
) {
  if (typeof tx?.adminAuditLog?.create !== 'function') {
    return null;
  }

  return tx.adminAuditLog.create({
    data: {
      adminId: adminId ?? null,
      action,
      targetType,
      targetId: targetId ?? null,
      details: sanitizeAuditDetails(details),
      createdAt,
    },
  });
}
