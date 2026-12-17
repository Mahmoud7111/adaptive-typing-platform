/**
 * Shared progress, key-evidence, pair-evidence and reporting DTO contracts.
 * Current GET /progress returns { sessions, keys, enrollments } without
 * server-side query filters; filter/pagination schemas below are draft
 * contracts for future server-side reporting endpoints and validated
 * client-side filtering.
 */
import { z } from 'zod';
import { keyStatSchema } from './dashboard.js';
import { enrollmentSummarySchema } from './enrollments.js';

export { keyStatSchema };

const count = z.number().int().nonnegative();
const metric = z.number().finite().nonnegative().nullable();
const accuracy = z.number().min(0).max(100).nullable();

export const LEARNING_MODES = ['lesson', 'practice', 'review'];
export const ASSESSMENT_MODES = ['placement'];

export const progressSessionModeSchema = z.enum([
  'placement',
  'lesson',
  'practice',
  'review',
]);

/** Return true when a session mode belongs to learning rather than assessment. */
export function isLearningMode(mode) {
  return LEARNING_MODES.includes(mode);
}

/** Return true when a session mode is an assessment (placement). */
export function isAssessmentMode(mode) {
  return ASSESSMENT_MODES.includes(mode);
}

/** Tracked letter pair evidence record (SRS 9.1). */
export const pairStatSchema = z.object({
  pair: z.string().length(2),
  accuracy,
  avgMs: metric,
  attempts: count,
  latencySamples: count,
  sessions: count,
});

/** Difficulty level integer bounded between 1 and 3 (SRS 9.2). */
export const difficultyLevelSchema = z.number().int().min(1).max(3);

/** Stable reason codes for explainable adaptive decisions (SYS-22). */
export const adaptiveReasonCodeSchema = z.enum([
  'EXPLORATION',
  'DUE_REVIEW',
  'WEAK_KEY',
  'WEAK_PAIR',
  'PLACEMENT_RECOMMENDED',
  'GATHER_EVIDENCE',
  'WEAK_KEY_PRACTICE',
  'ALL_MASTERED',
  'REVIEW_DUE',
  'DIFFICULTY_INCREASED',
  'DIFFICULTY_DECREASED',
  'DIFFICULTY_MIN_LEVEL',
  'DIFFICULTY_MAX_LEVEL',
  'DIFFICULTY_HELD_BELOW_GATE',
  'DIFFICULTY_HELD_SPEED',
  'DIFFICULTY_FEASIBILITY_LIMIT',
  'DIFFICULTY_HELD_INSUFFICIENT_EVIDENCE',
]);

/** Structured adaptive event record for explainable progression. */
export const adaptiveEventSchema = z.object({
  engineVersion: z.string(),
  reasonCode: adaptiveReasonCodeSchema,
  reasonParams: z.record(z.string(), z.any()).optional(),
  reason: z.string(),
  previousDifficulty: difficultyLevelSchema.optional(),
  difficulty: difficultyLevelSchema.optional(),
  focusKeys: z.array(z.string()).optional(),
  focusPairs: z.array(z.string()).optional(),
});

/** Completed session summary returned by GET /progress. */
export const progressSessionSchema = z.object({
  id: z.uuid(),
  mode: progressSessionModeSchema,
  netWpm: metric,
  grossWpm: metric,
  rawAccuracy: accuracy,
  finalAccuracy: accuracy,
  durationMs: z.number().finite().nonnegative(),
  xpEarned: count,
  completedAt: z.iso.datetime(),
  difficulty: difficultyLevelSchema.nullable().optional(),
});

/** Current GET /progress response DTO: sessions, shared key evidence and owned enrollments. */
export const progressResponseSchema = z.object({
  sessions: z.array(progressSessionSchema),
  keys: z.array(keyStatSchema),
  enrollments: z.array(enrollmentSummarySchema),
});

/**
 * Draft filter and pagination contract for future server-side progress queries.
 * Client-side filtering validates against this schema until the API adds query params.
 */
export const progressFiltersSchema = z
  .object({
    mode: z
      .enum([
        'all',
        'learning',
        'assessment',
        'placement',
        'lesson',
        'practice',
        'review',
      ])
      .default('all'),
    difficulty: z.enum(['all', '1', '2', '3']).default('all'),
    timeRange: z.enum(['all', '7d', '30d', '90d']).default('all'),
    page: z.number().int().positive().default(1),
    pageSize: z.number().int().positive().max(100).default(10),
  })
  .strict();

/** Response DTO for the admin access probe (GET /admin/ping). */
export const adminPingResponseSchema = z.object({
  message: z.string(),
});

