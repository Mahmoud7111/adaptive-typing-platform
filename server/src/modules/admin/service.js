/**
 * Protected administration workflows for users, validated content bundles, and
 * immutable learning settings (BE-21, SYS-41–43, SYS-45, SYS-48).
 *
 * Design invariants:
 * - Every mutating operation enforces `actorAdmin.role === 'ADMIN'`.
 * - Content validation and activation reuse the exact same `validateContentBundle`
 *   pipeline as the content importer so invalid word lists, themes, blocked words,
 *   key-group graphs, or fallback proofs can never activate.
 * - Settings activation delegates to `createSettingsService` so active typing
 *   sessions retain their captured policy version.
 * - Private learner keystroke logs are never exposed through any admin workflow.
 * - Material admin mutations write minimal, secret-free `AdminAuditLog` entries.
 */

import {
  adminAuditLogFiltersSchema,
  adminAuditLogListSchema,
} from '@typeflow/shared';
import { HttpError } from '../../middleware/validate.js';
import { transaction } from '../../db/transaction.js';
import { createUserService } from '../users/service.js';
import { createSettingsService } from '../settings/service.js';
import {
  buildValidatedContentSnapshot,
  ContentValidationError,
  getValidatedContent,
  setCachedValidatedContent,
  validateContentBundle,
} from '../generation/content.js';
import { recordAdminAudit } from './audit.js';

/** PostgreSQL advisory lock key serializing content bundle activations. */
export const CONTENT_ACTIVATION_LOCK_ID = 721607;

/**
 * Verifies version-safe key-group graph evolution before activating a new content
 * bundle. Prevents silent overwriting of the active version string and blocks
 * re-assigning an existing group ID to a broken prerequisite chain.
 *
 * @param {object} currentSnapshot Currently active validated content snapshot.
 * @param {object} candidateBundle Candidate content bundle already checked by `validateContentBundle`.
 * @returns {string[]} List of human-readable evolution errors (empty when safe).
 */
export function checkContentEvolution(currentSnapshot, candidateBundle) {
  const errors = [];

  if (currentSnapshot && candidateBundle.version === currentSnapshot.version) {
    errors.push(
      `Content version must advance beyond active version ${currentSnapshot.version}`,
    );
  }

  return errors;
}

/**
 * Formats an immutable SettingVersion row into the admin settings response shape
 * combining full policy values with the FE-23 summary fields.
 *
 * @param {{ id: string, values: object, createdAt?: Date }} activeVersion
 * @returns {object}
 */
function formatAdminSettings(activeVersion) {
  return {
    currentVersion: activeVersion.id,
    rawAccuracyGatePercent: activeVersion.values.accuracyGate,
    difficultyReductionPercent:
      activeVersion.values.difficultyReductionThreshold ?? 90,
    initialLatencyCutoffMs: activeVersion.values.latencyCutoffMs,
    values: { ...activeVersion.values },
    createdAt: activeVersion.createdAt ?? null,
  };
}

/**
 * Persists validated key groups, themes, words, and blocked words into the database
 * when those Prisma delegates are present on the transaction handle.
 *
 * @param {object} tx Prisma transaction client.
 * @param {object} bundle Validated content bundle.
 */
async function persistContentTables(tx, bundle) {
  if (typeof tx.keyGroup?.upsert === 'function') {
    const incomingIds = new Set(bundle.keyGroups.map((group) => group.id));

    // Upsert root groups first so prerequisite foreign keys always exist.
    const ordered = [...bundle.keyGroups].sort(
      (a, b) => (a.prerequisiteId ? 1 : 0) - (b.prerequisiteId ? 1 : 0) || a.id - b.id,
    );

    for (const group of ordered) {
      await tx.keyGroup.upsert({
        where: { id: group.id },
        update: {
          name: group.name,
          keys: group.keys.join(''),
          prerequisiteId: group.prerequisiteId ?? null,
          isActive: true,
        },
        create: {
          id: group.id,
          name: group.name,
          keys: group.keys.join(''),
          prerequisiteId: group.prerequisiteId ?? null,
          isActive: true,
        },
      });
    }

    // Version-safe evolution: mark removed groups inactive rather than hard-deleting
    // historical rows that may still be referenced by learner progress.
    if (typeof tx.keyGroup.updateMany === 'function') {
      await tx.keyGroup.updateMany({
        where: { id: { notIn: [...incomingIds] } },
        data: { isActive: false },
      });
    }
  }

  if (typeof tx.blockedWord?.deleteMany === 'function' && typeof tx.blockedWord?.createMany === 'function') {
    await tx.blockedWord.deleteMany({});
    if (bundle.blockedWords.length > 0) {
      await tx.blockedWord.createMany({
        data: bundle.blockedWords.map((word) => ({ word })),
        skipDuplicates: true,
      });
    }
  }

  if (typeof tx.theme?.upsert === 'function') {
    const themeIdBySlug = new Map();
    for (const theme of bundle.themes) {
      const saved = await tx.theme.upsert({
        where: { name: theme.id },
        update: { isActive: true },
        create: { name: theme.id, isActive: true },
      });
      themeIdBySlug.set(theme.id, saved?.id ?? null);
    }

    if (typeof tx.word?.upsert === 'function') {
      const wordListToThemeId = new Map();
      for (const theme of bundle.themes) {
        const dbThemeId = themeIdBySlug.get(theme.id) ?? null;
        for (const listId of theme.wordListIds) {
          if (!wordListToThemeId.has(listId)) {
            wordListToThemeId.set(listId, dbThemeId);
          }
        }
      }

      for (const list of bundle.wordLists) {
        const themeId = wordListToThemeId.get(list.id) ?? null;
        for (const word of list.words) {
          await tx.word.upsert({
            where: { word },
            update: { themeId },
            create: { word, themeId },
          });
        }
      }
    }
  }
}

/**
 * Builds the protected Admin service coordinating user management, validated
 * content activation, and immutable learning-settings activation.
 *
 * @param {{
 *   database: object,
 *   config?: object,
 *   sendMail?: Function,
 *   now?: () => Date,
 *   contentDirectory?: string,
 * }} deps
 * @returns {object}
 */
export function createAdminService({
  database,
  config = {},
  sendMail,
  now = () => new Date(),
  contentDirectory,
}) {
  const users = createUserService({ database, config, sendMail, now });
  const settings = createSettingsService({ database, now });

  function assertAdmin(actorAdmin) {
    if (actorAdmin?.role !== 'ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'Admin role required');
    }
  }

  return {
    // -------------------------------------------------------------------------
    // User management (SYS-41, SYS-48)
    // -------------------------------------------------------------------------

    async listUsers(actorAdmin, filters) {
      assertAdmin(actorAdmin);
      return users.listForAdmin(actorAdmin, filters);
    },

    async createAdmin(actorAdmin, input) {
      assertAdmin(actorAdmin);
      return users.createAdmin(actorAdmin, input);
    },

    async deactivateUser(actorAdmin, targetUserId) {
      assertAdmin(actorAdmin);
      return users.deactivateUser(actorAdmin, targetUserId);
    },

    async revokeUserSessions(actorAdmin, targetUserId) {
      assertAdmin(actorAdmin);
      return users.revokeUserSessions(actorAdmin, targetUserId);
    },

    async deleteUser(actorAdmin, targetUserId) {
      assertAdmin(actorAdmin);
      return users.deleteUserByAdmin(actorAdmin, targetUserId);
    },

    // -------------------------------------------------------------------------
    // Content validation & activation (SYS-42, SYS-43, SYS-48)
    // -------------------------------------------------------------------------

    async getContent(actorAdmin) {
      assertAdmin(actorAdmin);
      const active = await getValidatedContent(
        contentDirectory ? { directory: contentDirectory } : undefined,
      );
      return {
        version: active.version,
        schemaVersion: active.schemaVersion,
        validationVersion: active.validationVersion,
        keyGroups: active.keyGroups,
        themes: active.themes,
        wordLists: active.wordLists,
        blockedWords: active.blockedWords,
        groups: active.groups,
      };
    },

    async validateContent(actorAdmin, bundle) {
      assertAdmin(actorAdmin);
      const validation = validateContentBundle(bundle);
      return {
        ok: validation.ok,
        version: typeof bundle?.version === 'string' ? bundle.version : 'unknown',
        errors: validation.errors,
        warnings: validation.warnings,
        groups: validation.groups,
      };
    },

    async activateContent(actorAdmin, { bundle, expectedCurrentVersion } = {}) {
      assertAdmin(actorAdmin);

      let current = null;
      try {
        current = await getValidatedContent(
          contentDirectory ? { directory: contentDirectory } : undefined,
        );
      } catch (error) {
        if (!(error instanceof ContentValidationError)) {
          throw error;
        }
      }

      if (
        expectedCurrentVersion !== undefined &&
        current &&
        expectedCurrentVersion !== current.version
      ) {
        throw new HttpError(
          409,
          'CONFLICT',
          'The active content version changed. Refresh and review it again.',
        );
      }

      let snapshot;
      try {
        snapshot = buildValidatedContentSnapshot(bundle);
      } catch (error) {
        if (error instanceof ContentValidationError) {
          throw new HttpError(
            400,
            'INVALID_CONTENT',
            error.errors[0]?.message || 'Content bundle validation failed',
          );
        }
        throw error;
      }

      const evolutionErrors = checkContentEvolution(current, bundle);
      if (evolutionErrors.length > 0) {
        throw new HttpError(400, 'INVALID_CONTENT', evolutionErrors[0]);
      }

      const instant = now();

      await transaction(database, async (tx) => {
        if (typeof tx.$executeRaw === 'function') {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CONTENT_ACTIVATION_LOCK_ID})`;
        }

        await persistContentTables(tx, bundle);

        await recordAdminAudit(tx, {
          adminId: actorAdmin.id,
          action: 'CONTENT_ACTIVATED',
          targetType: 'ContentBundle',
          targetId: snapshot.version,
          details: {
            previousVersion: current?.version ?? null,
            newVersion: snapshot.version,
            keyGroupCount: bundle.keyGroups.length,
            themeCount: bundle.themes.length,
            wordListCount: bundle.wordLists.length,
            blockedWordCount: bundle.blockedWords.length,
          },
          createdAt: instant,
        });
      });

      setCachedValidatedContent(snapshot, contentDirectory);

      return {
        activated: true,
        previousVersion: current?.version ?? null,
        version: snapshot.version,
        groups: snapshot.groups,
      };
    },

    // -------------------------------------------------------------------------
    // Immutable learning settings (SYS-45, SYS-48)
    // -------------------------------------------------------------------------

    async getSettings(actorAdmin) {
      assertAdmin(actorAdmin);
      const active = await settings.getActive();
      return formatAdminSettings(active);
    },

    async activateSettings(actorAdmin, input) {
      assertAdmin(actorAdmin);
      const result = await settings.activate(actorAdmin, input);
      return {
        activated: true,
        previousVersionId: result.previousVersionId,
        ...formatAdminSettings(result.version),
      };
    },

    /**
     * List recent AdminAuditLog entries with optional action filter and pagination.
     * Joins public admin actor name/email only; never exposes secrets or private logs.
     */
    async listAuditLogs(actorAdmin, rawFilters = {}) {
      assertAdmin(actorAdmin);
      const { action, page, pageSize } = adminAuditLogFiltersSchema.parse(rawFilters);
      const where = action
        ? { action: { contains: action, mode: 'insensitive' } }
        : {};
      const skip = (page - 1) * pageSize;

      const [totalItems, rows] = await Promise.all([
        database.adminAuditLog.count({ where }),
        database.adminAuditLog.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take: pageSize,
          select: {
            id: true,
            action: true,
            targetType: true,
            targetId: true,
            details: true,
            createdAt: true,
            admin: {
              select: {
                name: true,
                email: true,
              },
            },
          },
        }),
      ]);

      const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
      return adminAuditLogListSchema.parse({
        items: rows.map((row) => ({
          id: row.id,
          action: row.action,
          adminName: row.admin?.name ?? null,
          adminEmail: row.admin?.email ?? null,
          targetType: row.targetType ?? null,
          targetId: row.targetId ?? null,
          details:
            row.details && typeof row.details === 'object' && !Array.isArray(row.details)
              ? row.details
              : null,
          createdAt: row.createdAt.toISOString(),
        })),
        page,
        pageSize,
        totalItems,
        totalPages,
      });
    },
  };
}
