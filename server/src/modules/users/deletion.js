/**
 * Cross-feature account deletion coordinator and recoverable external artifact
 * cleanup (BE-22, SYS-9, SYS-45, SYS-48, SYS-52, SRS §10.4).
 *
 * Guarantees:
 * - Inside the DB transaction: revokes active sessions, deletes auth tokens,
 *   anonymizes shared forum threads while deleting authored posts/reports,
 *   severs GenerationAttempt user/session links, pseudonymizes AdminAuditLog
 *   entries, and deletes the User graph (cascading sessions, raw logs, skill
 *   stats, course enrollments, rewards, and certificates).
 * - Outside the DB transaction: removes any generated PDF or private cached
 *   artifacts on disk/storage; on transient failure, queues the manifest in
 *   JobRun.checkpoint for durable catch-up retries without rolling back the
 *   committed account deletion.
 */

import { rm } from 'node:fs/promises';
import path from 'node:path';
import {
  pseudonymizeAuditLogsForDeletedUser,
  recordAdminAudit,
} from '../admin/audit.js';

/** Durable JobRun identifier for deferred privacy artifact cleanup catch-up. */
export const PRIVACY_ARTIFACT_CLEANUP_JOB = 'privacy-artifact-cleanup';

/**
 * Anonymizes shared discussion threads and removes authored forum posts before
 * deleting a user record, preserving replies from other contributors (SRS §10.4).
 *
 * @param {object} tx Prisma transaction client.
 * @param {string} userId User UUID being deleted.
 */
export async function cleanupForumContributions(tx, userId) {
  if (typeof tx.forumThread?.findMany === 'function') {
    const authoredThreads = await tx.forumThread.findMany({
      where: { userId },
      select: {
        id: true,
        posts: {
          select: { userId: true },
        },
      },
    });

    for (const thread of authoredThreads) {
      const hasOtherAuthors = thread.posts.some((post) => post.userId !== userId);

      if (hasOtherAuthors) {
        // Keep the discussion structure for replies, but remove its author and title.
        await tx.forumThread.update({
          where: { id: thread.id },
          data: { userId: null, title: null },
        });
      } else {
        // A thread with no other contributors has no structure to preserve.
        await tx.forumThread.delete({ where: { id: thread.id } });
      }
    }
  }

  if (typeof tx.forumPost?.deleteMany === 'function') {
    await tx.forumPost.deleteMany({ where: { userId } });
  }

  if (typeof tx.forumReport?.deleteMany === 'function') {
    await tx.forumReport.deleteMany({ where: { reporterId: userId } });
  }
}

/**
 * Executes the atomic database portion of account deletion across all features.
 * Must be called inside an open Prisma transaction after password/role/last-admin
 * checks have passed.
 *
 * @param {object} tx Prisma transaction client.
 * @param {object} options
 * @param {string} options.targetUserId UUID of the account being deleted.
 * @param {string} options.targetRole Role of the deleted account (`STUDENT`|`ADMIN`).
 * @param {Date} options.instant Effective deletion timestamp.
 * @param {string|null} [options.actorAdminId] Admin actor UUID when deleted by an admin.
 * @returns {Promise<{ pseudonym: string, artifactManifest: { userId: string, certificateCodes: string[], deletedAt: string } }>}
 */
export async function executeAccountDeletionInTransaction(
  tx,
  { targetUserId, targetRole, instant, actorAdminId = null },
) {
  // Collect external artifact references before cascading database rows.
  let certificateCodes = [];
  if (typeof tx.certificate?.findMany === 'function') {
    const certificates = await tx.certificate.findMany({
      where: { userId: targetUserId },
      select: { code: true },
    });
    certificateCodes = certificates
      .map((row) => row.code)
      .filter((code) => typeof code === 'string' && code.length > 0);
  }

  let sessionIds = [];
  if (typeof tx.typingSession?.findMany === 'function') {
    const sessions = await tx.typingSession.findMany({
      where: { userId: targetUserId },
      select: { id: true },
    });
    sessionIds = sessions.map((row) => row.id);
  }

  // Revoke active auth sessions explicitly before deletion (SYS-48).
  if (typeof tx.authSession?.updateMany === 'function') {
    await tx.authSession.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: instant },
    });
  }

  if (typeof tx.emailToken?.deleteMany === 'function') {
    await tx.emailToken.deleteMany({ where: { userId: targetUserId } });
  }

  await cleanupForumContributions(tx, targetUserId);

  // Sever linkability from GenerationAttempt rows (no FK cascade on that table).
  if (typeof tx.generationAttempt?.updateMany === 'function') {
    const whereClauses = [{ userId: targetUserId }];
    if (sessionIds.length > 0) {
      whereClauses.push({ sessionId: { in: sessionIds } });
    }
    await tx.generationAttempt.updateMany({
      where: { OR: whereClauses },
      data: { userId: null, sessionId: null },
    });
  }

  // Pseudonymize existing audit entries referencing the deleted user (SRS §10.4).
  const { pseudonym } = await pseudonymizeAuditLogsForDeletedUser(tx, targetUserId);

  // Delete the user row (cascades AuthSession, KeyStat, TypingSession/KeystrokeLog,
  // DailyActivity, UserBadge, XpEvent, Certificate, and CourseEnrollment).
  await tx.user.delete({ where: { id: targetUserId } });

  // Record admin-initiated deletion with pseudonymized targetId (never raw deleted UUID).
  if (actorAdminId) {
    await recordAdminAudit(tx, {
      adminId: actorAdminId,
      action: 'USER_DELETED',
      targetType: 'User',
      targetId: pseudonym,
      details: { deletedRole: targetRole, pseudonymized: true },
      createdAt: instant,
    });
  }

  return {
    pseudonym,
    artifactManifest: {
      userId: targetUserId,
      certificateCodes,
      deletedAt: instant.toISOString(),
    },
  };
}

/**
 * Default filesystem cleanup for generated certificate PDFs and private user
 * cache files under a configured artifact directory. Validates path segments so
 * traversal outside `artifactDir` is impossible.
 *
 * @param {{ userId: string, certificateCodes?: string[] }} manifest
 * @param {string|null|undefined} artifactDir Base directory for generated artifacts.
 * @returns {Promise<{ removedPaths: string[] }>}
 */
export async function removeLocalUserArtifacts(manifest, artifactDir) {
  if (!artifactDir) {
    return { removedPaths: [] };
  }

  const root = path.resolve(artifactDir);
  const targets = [];

  if (manifest.userId && /^[a-zA-Z0-9-]+$/.test(manifest.userId)) {
    targets.push(path.join(root, 'users', manifest.userId));
  }

  for (const code of manifest.certificateCodes ?? []) {
    if (typeof code === 'string' && /^[a-zA-Z0-9_-]+$/.test(code)) {
      targets.push(path.join(root, 'certificates', `${code}.pdf`));
    }
  }

  const removedPaths = [];
  for (const target of targets) {
    const resolved = path.resolve(target);
    if (!resolved.startsWith(root + path.sep)) {
      continue;
    }
    await rm(resolved, { recursive: true, force: true });
    removedPaths.push(resolved);
  }

  return { removedPaths };
}

/**
 * Appends a failed artifact cleanup manifest to the durable JobRun checkpoint so
 * background retries can finish cleanup after transient storage/FS failures.
 *
 * @param {object} database Prisma client.
 * @param {object} manifest Artifact cleanup manifest.
 * @param {Date} now Current timestamp.
 */
async function enqueuePendingArtifactCleanup(database, manifest, now) {
  if (typeof database?.jobRun?.findUnique !== 'function') {
    return;
  }

  const existing = await database.jobRun.findUnique({
    where: { jobName: PRIVACY_ARTIFACT_CLEANUP_JOB },
  });
  const priorPending = Array.isArray(existing?.checkpoint?.pending)
    ? existing.checkpoint.pending
    : [];
  const nextPending = [...priorPending, manifest].slice(-500);

  if (existing) {
    await database.jobRun.update({
      where: { jobName: PRIVACY_ARTIFACT_CLEANUP_JOB },
      data: {
        nextRunAt: now,
        checkpoint: { pending: nextPending },
      },
    });
  } else if (typeof database.jobRun.create === 'function') {
    await database.jobRun.create({
      data: {
        jobName: PRIVACY_ARTIFACT_CLEANUP_JOB,
        status: 'idle',
        nextRunAt: now,
        checkpoint: { pending: nextPending },
      },
    });
  }
}

/**
 * Executes external artifact cleanup outside the database transaction.
 * If cleanup fails transiently, queues the manifest in `JobRun.checkpoint` for
 * durable catch-up retries and returns `{ status: 'deferred' }` instead of
 * failing an already-committed account deletion.
 *
 * @param {object} options
 * @param {object} options.database Prisma client.
 * @param {object} options.artifactManifest Manifest returned by `executeAccountDeletionInTransaction`.
 * @param {string|null} [options.artifactDir] Optional local artifact storage directory.
 * @param {Function} [options.cleanupArtifacts] Optional custom async cleanup callback.
 * @param {() => Date} [options.now] Clock function.
 * @returns {Promise<{ status: 'cleaned'|'deferred' }>}
 */
export async function runRecoverableArtifactCleanup({
  database,
  artifactManifest,
  artifactDir = null,
  cleanupArtifacts = null,
  now = () => new Date(),
}) {
  try {
    if (typeof cleanupArtifacts === 'function') {
      await cleanupArtifacts(artifactManifest);
    } else {
      await removeLocalUserArtifacts(artifactManifest, artifactDir);
    }
    return { status: 'cleaned' };
  } catch {
    await enqueuePendingArtifactCleanup(database, artifactManifest, now());
    return { status: 'deferred' };
  }
}

/**
 * Durable job handler for `privacy-artifact-cleanup` (SYS-52).
 * Drains queued deletion artifact manifests from `JobRun.checkpoint.pending`,
 * saving incremental progress after each cleaned manifest.
 *
 * @param {object} options
 * @param {object|null} options.checkpoint Current JobRun checkpoint.
 * @param {Function} options.saveCheckpoint Checkpoint persistence callback.
 * @param {string|null} [options.artifactDir] Optional local artifact directory.
 * @param {Function} [options.cleanupArtifacts] Optional custom async cleanup callback.
 * @returns {Promise<{ processed: number, remaining: number, checkpoint: { pending: object[] } }>}
 */
export async function drainPendingArtifactCleanups({
  checkpoint,
  saveCheckpoint,
  artifactDir = null,
  cleanupArtifacts = null,
}) {
  const pending = Array.isArray(checkpoint?.pending) ? [...checkpoint.pending] : [];
  let processed = 0;
  const remaining = [];

  for (let index = 0; index < pending.length; index += 1) {
    const manifest = pending[index];
    try {
      if (typeof cleanupArtifacts === 'function') {
        await cleanupArtifacts(manifest);
      } else {
        await removeLocalUserArtifacts(manifest, artifactDir);
      }
      processed += 1;
      if (typeof saveCheckpoint === 'function') {
        await saveCheckpoint({ pending: [...remaining, ...pending.slice(index + 1)] });
      }
    } catch {
      remaining.push(manifest);
    }
  }

  return {
    processed,
    remaining: remaining.length,
    checkpoint: { pending: remaining },
  };
}
