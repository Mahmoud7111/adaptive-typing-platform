import { z } from 'zod';
import {
  courseDetailSchema,
  coursePathResponseSchema,
  courseSummarySchema,
} from './courses.js';

export const enrollmentStatusSchema = z.enum(['active', 'completed', 'paused']);

export const enrollmentSummarySchema = z.object({
  id: z.string().min(1),
  courseId: z.string().min(1),
  courseVersionId: z.string().min(1),
  status: enrollmentStatusSchema,
  enrolledAt: z.string(),
  lastActiveAt: z.string(),
  completedAt: z.string().nullable().optional(),
  progressPercent: z.number().min(0).max(100),
  completedLessonsCount: z.number().int().nonnegative(),
  totalLessonsCount: z.number().int().nonnegative(),
  course: courseSummarySchema.optional(),
  currentUnit: z
    .object({
      id: z.string(),
      title: z.string(),
      index: z.number(),
    })
    .optional(),
  currentLesson: z
    .object({
      id: z.string(),
      title: z.string(),
      index: z.number(),
      type: z.string().optional(),
    })
    .optional(),
  resumeLink: z.string().optional(),
});

export const myEnrollmentsResponseSchema = z.object({
  enrollments: z.array(enrollmentSummarySchema),
});

export const enrollCourseResponseSchema = z.object({
  enrollment: enrollmentSummarySchema,
});

export const enrollCourseRequestSchema = z.object({
  courseId: z.string().min(1),
});

/** Placement diagnostic outcome and provenance schemas (SYS-16, SYS-60) */
export const placementDecisionStatusSchema = z.enum(['not_started', 'completed', 'skipped']);
export const placementStartingLevelSchema = z.enum(['beginner', 'intermediate', 'advanced']);

export const placementExemptionRecordSchema = z.object({
  groupId: z.number().int(),
  groupName: z.string(),
  prerequisiteId: z.number().int().nullable().optional(),
  reason: z.string(),
});

export const placementDecisionSchema = z.object({
  status: placementDecisionStatusSchema,
  decision: z.enum(['beginner_placed', 'exemptions_granted', 'skipped']),
  startingLevel: placementStartingLevelSchema,
  eligibleGroupIds: z.array(z.number().int()).default([]),
  unlockedKeys: z.array(z.string()).default([]),
  exemptions: z.array(placementExemptionRecordSchema).default([]),
  reasonCode: z.string(),
  reason: z.string(),
  assessedAt: z.string().optional(),
  provenance: z
    .object({
      engineVersion: z.string(),
      targetWpm: z.number().optional(),
      targetLatencyMs: z.number().optional(),
      maxAllowedLatency: z.number().optional(),
    })
    .optional(),
});

export const courseEntryRecommendationSchema = z.object({
  courseId: z.string(),
  courseTitle: z.string().optional(),
  startingLessonId: z.string().nullable(),
  startingUnitId: z.string().nullable(),
  actionLabel: z.string(),
  reasonCode: z.string(),
  reason: z.string(),
  exemptLessonIds: z.array(z.string()).default([]),
  requiresEntryCheck: z.boolean().default(false),
});

export const reassessmentEligibilitySchema = z.object({
  allowed: z.boolean(),
  remainingMs: z.number().nonnegative(),
  nextAllowedAt: z.string().nullable().optional(),
  reasonCode: z.string().optional(),
  reason: z.string().optional(),
});

export const ownedEnrollmentPathResponseSchema = z.object({
  enrollment: enrollmentSummarySchema,
  course: courseDetailSchema,
  path: coursePathResponseSchema,
});

/** Minimal objective provenance & completion state for BE-13 (SYS-59–61, SYS-64). */
export const objectiveStateSchema = z.enum([
  'locked',
  'available',
  'in-progress',
  'completed',
  'placement-exempt',
]);

export const objectiveProvenanceSchema = z.object({
  lessonId: z.string().min(1),
  status: objectiveStateSchema,
  contributingSessionIds: z.array(z.string()).default([]),
  attempts: z.number().int().nonnegative().default(0),
  passedSessions: z.number().int().nonnegative().default(0),
  bestAccuracy: z.number().min(0).max(100).nullable().optional(),
  bestNetWpm: z.number().finite().nonnegative().nullable().optional(),
  lastEvaluatedAt: z.string().nullable().optional(),
  exemptionPolicy: z
    .object({
      policyVersion: z.string(),
      reasonCode: z.string(),
      reason: z.string(),
      evaluatedAt: z.string().optional(),
    })
    .nullable()
    .optional(),
});

export const courseObjectiveEvaluationSchema = z.object({
  courseId: z.string().min(1),
  courseVersionId: z.string().min(1),
  enrollmentId: z.string().min(1),
  courseCompleted: z.boolean(),
  completedLessonsCount: z.number().int().nonnegative(),
  placementExemptionsCount: z.number().int().nonnegative(),
  totalLessonsCount: z.number().int().nonnegative(),
  checkpointCompletedCount: z.number().int().nonnegative(),
  checkpointTotalCount: z.number().int().nonnegative(),
  objectives: z.array(objectiveProvenanceSchema),
});
