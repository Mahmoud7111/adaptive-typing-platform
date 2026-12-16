/**
 * Immutable versioned learning-settings service (BE-09, SYS-45, SYS-48).
 *
 * Design invariants:
 * - Settings versions are immutable once created; activation creates a new row
 *   and never mutates prior SettingVersion records or active TypingSession rules.
 * - New sessions capture the currently active settings version at start time;
 *   existing in-flight or completed sessions retain their originally captured version.
 * - Activation uses an advisory transaction lock and optimistic expected-version
 *   concurrency checks, recording an AdminAuditLog entry without secrets.
 * - Preserves starter.js ('teammate-migration-v1') as the baseline development policy.
 */

import { z } from 'zod';
import { HttpError } from '../../middleware/validate.js';
import { transaction } from '../../db/transaction.js';
import { recordAdminAudit } from '../admin/audit.js';

/** PostgreSQL advisory lock key serializing settings version activations. */
export const SETTINGS_ACTIVATION_LOCK_ID = 721606;

/** Baseline starter policy ID seeded by starter.js. */
export const STARTER_SETTINGS_ID = 'teammate-migration-v1';

/**
 * Full runtime practice policy schema stored inside SettingVersion.values.
 * Preserves all starter.js fields and supports optional difficultyReductionThreshold.
 */
export const practicePolicySchema = z
  .object({
    accuracyGate: z.number().min(80).max(99),
    difficultyReductionThreshold: z.number().min(70).max(94).optional(),
    alpha: z.number().min(0).max(1),
    masteryAccuracy: z.number().min(0).max(100),
    masteryAttempts: z.number().int().positive(),
    masteryLatencySamples: z.number().int().positive(),
    masterySessions: z.number().int().positive(),
    latencyCutoffMs: z.number().min(500).max(5000),
    maxKeystrokes: z.number().int().positive(),
    maxWpm: z.number().positive(),
    clockToleranceMs: z.number().nonnegative(),
    minimumRewardMs: z.number().nonnegative(),
    xpPerLevel: z.number().int().positive(),
    xpFormula: z.literal('floor(finalCorrect * rawAccuracy / 100)'),
    logRetentionDays: z.number().int().positive(),
    sessionExpiryMs: z.number().positive(),
  })
  .refine(
    (values) =>
      values.difficultyReductionThreshold === undefined ||
      values.difficultyReductionThreshold < values.accuracyGate,
    {
      message: 'difficultyReductionThreshold must be below accuracyGate',
      path: ['difficultyReductionThreshold'],
    },
  );

/**
 * Input schema for activating a new immutable settings version.
 * Accepts either full policy overrides or the FE-23 field aliases
 * (rawAccuracyGatePercent, difficultyReductionPercent, initialLatencyCutoffMs).
 */
export const activateSettingsSchema = z
  .object({
    expectedCurrentVersion: z.string().trim().min(1).max(100),
    nextVersion: z.string().trim().min(1).max(100).optional(),
    accuracyGate: z.number().min(80).max(99).optional(),
    difficultyReductionThreshold: z.number().min(70).max(94).optional(),
    latencyCutoffMs: z.number().min(500).max(5000).optional(),
    rawAccuracyGatePercent: z.number().int().min(80).max(99).optional(),
    difficultyReductionPercent: z.number().int().min(70).max(94).optional(),
    initialLatencyCutoffMs: z.number().int().min(500).max(5000).optional(),
    alpha: z.number().min(0).max(1).optional(),
    masteryAccuracy: z.number().min(0).max(100).optional(),
    masteryAttempts: z.number().int().positive().optional(),
    masteryLatencySamples: z.number().int().positive().optional(),
    masterySessions: z.number().int().positive().optional(),
    maxKeystrokes: z.number().int().positive().optional(),
    maxWpm: z.number().positive().optional(),
    clockToleranceMs: z.number().nonnegative().optional(),
    minimumRewardMs: z.number().nonnegative().optional(),
    xpPerLevel: z.number().int().positive().optional(),
    logRetentionDays: z.number().int().positive().optional(),
    sessionExpiryMs: z.number().positive().optional(),
  })
  .strict();

/**
 * Derives the next semantic version identifier from a previous version string.
 * Converts starter IDs like 'teammate-migration-v1' to 'v1.0.1' and bumps
 * patch numbers for existing 'vX.Y.Z' identifiers.
 *
 * @param {string} currentId Current active settings version ID.
 * @returns {string} Next deterministic version identifier.
 */
export function deriveNextVersionId(currentId) {
  const match = String(currentId).match(/^v(\d+)\.(\d+)\.(\d+)$/);
  if (match) {
    return `v${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
  }
  return 'v1.0.1';
}

/**
 * Fetches the currently active immutable SettingVersion row.
 * Selects the newest version by (createdAt DESC, id DESC) when `findFirst` is
 * supported, falling back to the starter version ID for mock/minimal clients.
 *
 * @param {object} database Prisma client or transaction client.
 * @returns {Promise<{ id: string, values: object, createdAt?: Date }>} Validated active version.
 * @throws {HttpError} 503 CONTENT_NOT_READY if no valid settings version exists.
 */
export async function getActiveSettings(database) {
  let active = null;

  if (typeof database.settingVersion?.findFirst === 'function') {
    active = await database.settingVersion.findFirst({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  if (!active && typeof database.settingVersion?.findUnique === 'function') {
    active = await database.settingVersion.findUnique({
      where: { id: STARTER_SETTINGS_ID },
    });
  }

  const parsed = practicePolicySchema.safeParse(active?.values);
  if (!active || !parsed.success) {
    throw new HttpError(
      503,
      'CONTENT_NOT_READY',
      'Run the development seed or review the practice policy',
    );
  }

  return {
    id: active.id,
    values: Object.freeze({ ...parsed.data }),
    createdAt: active.createdAt,
  };
}

/**
 * Retrieves a specific historical immutable settings version by its ID.
 *
 * @param {object} database Prisma client or transaction client.
 * @param {string} versionId Settings version identifier.
 * @returns {Promise<{ id: string, values: object, createdAt?: Date }>}
 * @throws {HttpError} 404 NOT_FOUND if the version does not exist.
 */
export async function getSettingsById(database, versionId) {
  const found = await database.settingVersion.findUnique({
    where: { id: versionId },
  });
  if (!found) {
    throw new HttpError(404, 'NOT_FOUND', 'Settings version not found');
  }
  return {
    id: found.id,
    values: Object.freeze({ ...found.values }),
    createdAt: found.createdAt,
  };
}

/**
 * Builds the immutable settings service with injectable database and clock.
 *
 * @param {{ database: object, now?: () => Date }} deps
 * @returns {object} Settings read and versioned activation operations.
 */
export function createSettingsService({ database, now = () => new Date() }) {
  return {
    /** Return the currently active immutable settings version. */
    async getActive() {
      return getActiveSettings(database);
    },

    /** Return a specific immutable settings version by ID. */
    async getById(versionId) {
      return getSettingsById(database, versionId);
    },

    /**
     * Validates and activates a new immutable SettingVersion for future sessions only.
     * Existing active or completed sessions keep their previously captured version.
     *
     * @param {object} actorAdmin Authenticated admin user (`{ id, role }`).
     * @param {object} rawInput Activation payload including `expectedCurrentVersion`.
     * @returns {Promise<{ activated: boolean, previousVersionId: string, version: object }>}
     * @throws {HttpError} 403 FORBIDDEN, 400 INVALID_REQUEST, or 409 CONFLICT.
     */
    async activate(actorAdmin, rawInput) {
      if (actorAdmin?.role !== 'ADMIN') {
        throw new HttpError(403, 'FORBIDDEN', 'Admin role required');
      }

      const inputParsed = activateSettingsSchema.safeParse(rawInput);
      if (!inputParsed.success) {
        throw new HttpError(
          400,
          'INVALID_REQUEST',
          'Check the learning settings and try again',
        );
      }

      const input = inputParsed.data;

      return transaction(database, async (tx) => {
        // Serialize concurrent activations so only one expectedCurrentVersion succeeds.
        if (typeof tx.$executeRaw === 'function') {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SETTINGS_ACTIVATION_LOCK_ID})`;
        }

        const current = await getActiveSettings(tx);

        if (input.expectedCurrentVersion !== current.id) {
          throw new HttpError(
            409,
            'CONFLICT',
            'The settings version changed. Refresh and review it again.',
          );
        }

        const mergedValues = {
          ...current.values,
          ...(input.accuracyGate !== undefined ? { accuracyGate: input.accuracyGate } : {}),
          ...(input.rawAccuracyGatePercent !== undefined
            ? { accuracyGate: input.rawAccuracyGatePercent }
            : {}),
          ...(input.difficultyReductionThreshold !== undefined
            ? { difficultyReductionThreshold: input.difficultyReductionThreshold }
            : {}),
          ...(input.difficultyReductionPercent !== undefined
            ? { difficultyReductionThreshold: input.difficultyReductionPercent }
            : {}),
          ...(input.latencyCutoffMs !== undefined
            ? { latencyCutoffMs: input.latencyCutoffMs }
            : {}),
          ...(input.initialLatencyCutoffMs !== undefined
            ? { latencyCutoffMs: input.initialLatencyCutoffMs }
            : {}),
          ...(input.alpha !== undefined ? { alpha: input.alpha } : {}),
          ...(input.masteryAccuracy !== undefined
            ? { masteryAccuracy: input.masteryAccuracy }
            : {}),
          ...(input.masteryAttempts !== undefined
            ? { masteryAttempts: input.masteryAttempts }
            : {}),
          ...(input.masteryLatencySamples !== undefined
            ? { masteryLatencySamples: input.masteryLatencySamples }
            : {}),
          ...(input.masterySessions !== undefined
            ? { masterySessions: input.masterySessions }
            : {}),
          ...(input.maxKeystrokes !== undefined
            ? { maxKeystrokes: input.maxKeystrokes }
            : {}),
          ...(input.maxWpm !== undefined ? { maxWpm: input.maxWpm } : {}),
          ...(input.clockToleranceMs !== undefined
            ? { clockToleranceMs: input.clockToleranceMs }
            : {}),
          ...(input.minimumRewardMs !== undefined
            ? { minimumRewardMs: input.minimumRewardMs }
            : {}),
          ...(input.xpPerLevel !== undefined ? { xpPerLevel: input.xpPerLevel } : {}),
          ...(input.logRetentionDays !== undefined
            ? { logRetentionDays: input.logRetentionDays }
            : {}),
          ...(input.sessionExpiryMs !== undefined
            ? { sessionExpiryMs: input.sessionExpiryMs }
            : {}),
        };

        const validatedPolicy = practicePolicySchema.safeParse(mergedValues);
        if (!validatedPolicy.success) {
          throw new HttpError(
            400,
            'INVALID_REQUEST',
            validatedPolicy.error.issues[0]?.message ||
              'Learning settings failed policy validation',
          );
        }

        const nextId = input.nextVersion ?? deriveNextVersionId(current.id);
        const existingWithId = await tx.settingVersion.findUnique({
          where: { id: nextId },
        });
        if (existingWithId) {
          throw new HttpError(
            409,
            'CONFLICT',
            'Settings version identifier already exists',
          );
        }

        const instant = now();
        const created = await tx.settingVersion.create({
          data: {
            id: nextId,
            values: validatedPolicy.data,
            createdAt: instant,
          },
        });

        await recordAdminAudit(tx, {
          adminId: actorAdmin.id,
          action: 'SETTINGS_ACTIVATED',
          targetType: 'SettingVersion',
          targetId: created.id,
          details: {
            previousVersionId: current.id,
            newVersionId: created.id,
            accuracyGate: validatedPolicy.data.accuracyGate,
            latencyCutoffMs: validatedPolicy.data.latencyCutoffMs,
          },
          createdAt: instant,
        });

        return {
          activated: true,
          previousVersionId: current.id,
          version: {
            id: created.id,
            values: Object.freeze({ ...validatedPolicy.data }),
            createdAt: created.createdAt ?? instant,
          },
        };
      });
    },
  };
}
