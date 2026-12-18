import { z } from 'zod';

export const courseLevelSchema = z.enum(['beginner', 'intermediate', 'advanced']);
export const courseTopicSchema = z.enum(['foundations', 'speed', 'numbers_symbols', 'code_prose']);
export const courseStatusSchema = z.enum(['draft', 'published', 'archived']);

export const lessonPreviewSchema = z.object({
  id: z.string().min(1),
  lessonIndex: z.number().int().nonnegative(),
  title: z.string().min(1),
  type: z.enum(['lesson', 'practice', 'checkpoint', 'review']),
  keysIntroduced: z.array(z.string()).optional(),
});

export const unitPreviewSchema = z.object({
  id: z.string().min(1),
  unitIndex: z.number().int().nonnegative(),
  title: z.string().min(1),
  description: z.string().optional(),
  lessonCount: z.number().int().nonnegative(),
  lessons: z.array(lessonPreviewSchema).optional(),
});

export const courseSummarySchema = z.object({
  id: z.string().min(1),
  versionId: z.string().min(1),
  slug: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  level: courseLevelSchema,
  topic: courseTopicSchema,
  status: z.enum(['published', 'archived']),
  estimatedHours: z.number().positive(),
  totalUnits: z.number().int().nonnegative(),
  totalLessons: z.number().int().nonnegative(),
  keyFocus: z.string(),
  tags: z.array(z.string().min(1)).default([]),
  prerequisites: z.array(z.string()),
  objectives: z.array(z.string()),
});

export const courseDetailSchema = courseSummarySchema.extend({
  units: z.array(unitPreviewSchema),
});

export const courseCatalogResponseSchema = z.object({
  courses: z.array(courseSummarySchema),
});

/** Query fields accepted by the public catalog; draft rows are never returned. */
export const courseCatalogQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  level: z.union([courseLevelSchema, z.literal('all')]).optional(),
  topic: z.union([courseTopicSchema, z.literal('all')]).optional(),
  tag: z.string().trim().max(50).optional(),
  status: z.enum(['all', 'published', 'archived']).default('published'),
});

export const courseDetailResponseSchema = courseDetailSchema;

/** Admin lesson authoring schema within course draft units (SYS-58, SYS-59, SYS-63). */
export const adminLessonAuthoringSchema = z.object({
  id: z.string().min(1),
  lessonIndex: z.number().int().nonnegative(),
  title: z.string().min(1, 'Lesson title is required'),
  type: z.enum(['lesson', 'practice', 'checkpoint', 'review']).default('lesson'),
  keysIntroduced: z.array(z.string()).optional().default([]),
  allowedModes: z.array(z.string()).optional().default(['practice']),
  difficulty: courseLevelSchema.optional().default('beginner'),
  text: z.string().max(4000).optional().default(''),
  contentRef: z.string().optional().default(''),
  prerequisites: z.array(z.string()).optional().default([]),
  completionCriteria: z
    .object({
      minAccuracy: z.number().min(0).max(100).optional().default(92),
      targetWpm: z.number().nonnegative().optional().default(20),
    })
    .optional(),
});

/** Admin unit authoring schema within course drafts */
export const adminUnitAuthoringSchema = z.object({
  id: z.string().min(1),
  unitIndex: z.number().int().nonnegative(),
  title: z.string().min(1, 'Unit title is required'),
  description: z.string().default(''),
  lessonCount: z.number().int().nonnegative().default(0),
  lessons: z.array(adminLessonAuthoringSchema).optional().default([]),
});

/** Admin course metadata schema (SYS-58, SYS-62) */
export const adminCourseMetadataSchema = z.object({
  id: z.string().min(1),
  versionId: z.string().min(1),
  versionLabel: z.string().min(1, 'Version label is required'),
  slug: z
    .string()
    .min(1, 'Slug is required')
    .regex(/^[a-z0-9-]+$/, 'Slug must consist of lowercase letters, numbers, and hyphens'),
  title: z.string().min(1, 'Title is required'),
  description: z.string().default(''),
  level: courseLevelSchema,
  topic: courseTopicSchema,
  status: courseStatusSchema,
  estimatedHours: z.number().positive('Estimated hours must be a positive number'),
  keyFocus: z.string().min(1, 'Key focus is required'),
  tags: z.array(z.string().min(1)).default([]),
  prerequisites: z.array(z.string().min(1)).default([]),
  objectives: z.array(z.string().min(1)).min(1, 'At least one learning objective is required'),
  revision: z.number().int().nonnegative().default(1),
  updatedAt: z.string().optional(),
  author: z.string().optional(),
});

/** Admin full course authoring schema including ordered units */
export const adminCourseDetailSchema = adminCourseMetadataSchema.extend({
  units: z.array(adminUnitAuthoringSchema).default([]),
  totalUnits: z.number().int().nonnegative().optional(),
  totalLessons: z.number().int().nonnegative().optional(),
});

/** Admin courses list item */
export const adminCourseSummarySchema = adminCourseMetadataSchema.extend({
  totalUnits: z.number().int().nonnegative(),
  totalLessons: z.number().int().nonnegative(),
});

/** Admin courses list response */
export const adminCourseListResponseSchema = z.object({
  courses: z.array(adminCourseSummarySchema),
});

/**
 * Node progression states required by SYS-58-61 for course learning paths:
 * - locked: Prerequisites unmet
 * - available: Ready to begin
 * - in-progress: Active current lesson
 * - completed: Official server replay passed
 * - placement-exempt: Verified competence by initial diagnostic (distinct from completed/mastered)
 */
export const lessonNodeStatusSchema = z.enum([
  'locked',
  'available',
  'in-progress',
  'completed',
  'placement-exempt',
]);

export const lessonEvidenceStatusSchema = z.enum([
  'unknown',
  'weak',
  'stale',
  'qualified',
]);

export const lessonExemptionPolicySchema = z.object({
  policyVersion: z.string(),
  reasonCode: z.string(),
  reason: z.string(),
  evaluatedAt: z.string().optional(),
});

export const lessonNodeSchema = z.object({
  id: z.string().min(1),
  lessonIndex: z.number().int().nonnegative(),
  title: z.string().min(1),
  type: z.enum(['lesson', 'practice', 'checkpoint', 'review']),
  status: lessonNodeStatusSchema,
  reason: z.string().optional(),
  reasonCode: z.string().optional(),
  evidenceStatus: lessonEvidenceStatusSchema.optional(),
  keysIntroduced: z.array(z.string()).default([]),
  contributingSessionIds: z.array(z.string()).optional(),
  exemptionPolicy: lessonExemptionPolicySchema.optional(),
  completionCriteria: z
    .object({
      minAccuracy: z.number().min(0).max(100).optional(),
      targetWpm: z.number().nonnegative().optional(),
    })
    .optional(),
  isNextAction: z.boolean().default(false),
});

export const unitPathSchema = z.object({
  id: z.string().min(1),
  unitIndex: z.number().int().nonnegative(),
  title: z.string().min(1),
  description: z.string().optional(),
  status: z.enum(['locked', 'available', 'in-progress', 'completed']),
  lessonCount: z.number().int().nonnegative(),
  completedLessonsCount: z.number().int().nonnegative(),
  lessons: z.array(lessonNodeSchema),
});

export const nextActionSchema = z.object({
  lessonId: z.string().min(1),
  unitId: z.string().min(1),
  title: z.string().min(1),
  type: z.enum(['lesson', 'practice', 'checkpoint', 'review']),
  actionLabel: z.string(),
  reason: z.string(),
});

export const coursePathResponseSchema = z.object({
  courseId: z.string().min(1),
  courseVersionId: z.string().min(1),
  courseTitle: z.string().min(1),
  enrollmentId: z.string().min(1),
  status: z.enum(['active', 'completed', 'paused']),
  progressPercent: z.number().min(0).max(100),
  completedLessonsCount: z.number().int().nonnegative(),
  totalLessonsCount: z.number().int().nonnegative(),
  placementExemptionsCount: z.number().int().nonnegative().default(0),
  nextAction: nextActionSchema.nullable(),
  units: z.array(unitPathSchema),
});

export const courseSessionContextSchema = z.object({
  courseId: z.string().min(1),
  courseVersionId: z.string().optional(),
  enrollmentId: z.string().min(1),
  lessonId: z.string().min(1),
  mode: z.string().default('practice'),
});

/** Single validation diagnostic from course graph & feasibility validation (SYS-58, SYS-62, SYS-63). */
export const courseValidationIssueSchema = z.object({
  severity: z.enum(['error', 'warning']),
  code: z.string().min(1),
  nodeId: z.string().optional(),
  unitId: z.string().optional(),
  message: z.string().min(1),
});

/** Course validation response DTO. */
export const courseValidationResponseSchema = z.object({
  valid: z.boolean(),
  issues: z.array(courseValidationIssueSchema),
});

/** Admin course list query parameters. */
export const adminCourseListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['all', 'draft', 'published', 'archived']).default('all'),
  level: z.union([courseLevelSchema, z.literal('all')]).optional(),
  topic: z.union([courseTopicSchema, z.literal('all')]).optional(),
});

/** Request body to create a new course with its initial draft version. */
export const createAdminCourseRequestSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1, 'Slug is required')
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Slug must consist of lowercase letters, numbers, and hyphens'),
  versionLabel: z.string().trim().min(1).max(40).default('v1.0.0-draft'),
  title: z.string().trim().min(1, 'Title is required').max(160),
  description: z.string().max(2000).default(''),
  level: courseLevelSchema.default('beginner'),
  topic: courseTopicSchema.default('foundations'),
  estimatedHours: z.number().positive('Estimated hours must be a positive number'),
  keyFocus: z.string().trim().min(1, 'Key focus is required').max(200),
  tags: z.array(z.string().trim().min(1)).default([]),
  prerequisites: z.array(z.string().trim().min(1)).default([]),
  objectives: z.array(z.string().trim().min(1)).min(1, 'At least one learning objective is required'),
  units: z.array(adminUnitAuthoringSchema).default([]),
});

/** Request body to update an existing draft version with optimistic concurrency revision. */
export const updateAdminCourseRequestSchema = createAdminCourseRequestSchema
  .omit({ slug: true })
  .extend({
    slug: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9-]+$/)
      .optional(),
    expectedRevision: z.number().int().positive(),
    forceSave: z.boolean().optional().default(false),
  });

/** Request body to publish a validated course draft into an immutable snapshot. */
export const publishCourseRequestSchema = z.object({
  versionLabel: z.string().trim().min(1).max(40).optional(),
  expectedRevision: z.number().int().positive().optional(),
});

/** Request body for non-persistent admin course path preview (SYS-63). */
export const previewCourseRequestSchema = z.object({
  mode: z.enum(['novice', 'experienced']).default('novice'),
});


/**
 * Pure DAG & content feasibility validator for authored course drafts (SYS-58, SYS-62, SYS-63).
 * Detects prerequisite cycles, unreachable lessons, empty units, missing objectives,
 * and impossible fallback/alphabet configurations, identifying the affected node/unit.
 *
 * @param {object} course
 * @returns {{ valid: boolean, issues: Array<{ severity: 'error'|'warning', code: string, nodeId?: string, unitId?: string, message: string }> }}
 */
export function validateCourseGraph(course) {
  const issues = [];

  if (!course || typeof course !== 'object') {
    return {
      valid: false,
      issues: [{ severity: 'error', code: 'INVALID_COURSE', message: 'Course payload is missing.' }],
    };
  }

  if (!Array.isArray(course.objectives) || course.objectives.length === 0) {
    issues.push({
      severity: 'error',
      code: 'MISSING_OBJECTIVES',
      message: 'Course must define at least one learning objective.',
    });
  }

  const units = Array.isArray(course.units) ? course.units : [];
  if (units.length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_COURSE',
      message: 'Course must contain at least one curriculum unit before publication.',
    });
    return { valid: false, issues };
  }

  const lessonMap = new Map();
  const duplicateIds = new Set();

  for (const unit of units) {
    const lessons = Array.isArray(unit.lessons) ? unit.lessons : [];
    if (lessons.length === 0) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_UNIT',
        unitId: unit.id,
        message: `Unit "${unit.title || unit.id}" has no lessons.`,
      });
    }

    for (const lesson of lessons) {
      if (lessonMap.has(lesson.id)) {
        duplicateIds.add(lesson.id);
        issues.push({
          severity: 'error',
          code: 'DUPLICATE_NODE_ID',
          nodeId: lesson.id,
          unitId: unit.id,
          message: `Duplicate lesson ID "${lesson.id}" detected in unit "${unit.title || unit.id}".`,
        });
      } else {
        lessonMap.set(lesson.id, { lesson, unitId: unit.id });
      }
    }
  }

  // Validate per-lesson criteria & fallback feasibility
  for (const [lessonId, { lesson, unitId }] of lessonMap.entries()) {
    const prereqs = Array.isArray(lesson.prerequisites) ? lesson.prerequisites : [];
    for (const prereqId of prereqs) {
      if (prereqId === lessonId) {
        issues.push({
          severity: 'error',
          code: 'CYCLE_DETECTED',
          nodeId: lessonId,
          unitId,
          message: `Lesson "${lesson.title || lessonId}" cannot depend on itself as a prerequisite.`,
        });
      } else if (!lessonMap.has(prereqId)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_PREREQUISITE',
          nodeId: lessonId,
          unitId,
          message: `Lesson "${lesson.title || lessonId}" references unknown prerequisite "${prereqId}".`,
        });
      }
    }

    const keys = Array.isArray(lesson.keysIntroduced) ? lesson.keysIntroduced : [];
    if (keys.some((k) => typeof k !== 'string' || !k.trim())) {
      issues.push({
        severity: 'error',
        code: 'IMPOSSIBLE_FALLBACK',
        nodeId: lessonId,
        unitId,
        message: `Lesson "${lesson.title || lessonId}" contains an empty or invalid key focus token.`,
      });
    }

    const criteria = lesson.completionCriteria;
    if (criteria) {
      if (typeof criteria.minAccuracy === 'number' && (criteria.minAccuracy < 50 || criteria.minAccuracy > 100)) {
        issues.push({
          severity: 'error',
          code: 'IMPOSSIBLE_FALLBACK',
          nodeId: lessonId,
          unitId,
          message: `Lesson "${lesson.title || lessonId}" has an invalid minimum accuracy (${criteria.minAccuracy}%). Must be between 50% and 100%.`,
        });
      }
    } else if (lesson.type === 'checkpoint') {
      issues.push({
        severity: 'warning',
        code: 'MISSING_CHECKPOINT_TARGET',
        nodeId: lessonId,
        unitId,
        message: `Checkpoint "${lesson.title || lessonId}" has no explicit target WPM or accuracy gate.`,
      });
    }
  }

  // 3-color DFS cycle detection across prerequisite graph
  // 0 = unvisited, 1 = visiting, 2 = visited
  const visitState = new Map();
  const cycleNodes = new Set();

  function dfs(nodeId) {
    const state = visitState.get(nodeId) || 0;
    if (state === 1) {
      cycleNodes.add(nodeId);
      return true;
    }
    if (state === 2) return false;

    visitState.set(nodeId, 1);
    const entry = lessonMap.get(nodeId);
    const prereqs = Array.isArray(entry?.lesson?.prerequisites) ? entry.lesson.prerequisites : [];
    for (const prereqId of prereqs) {
      if (lessonMap.has(prereqId) && prereqId !== nodeId) {
        if (dfs(prereqId)) {
          cycleNodes.add(nodeId);
        }
      }
    }
    visitState.set(nodeId, 2);
    return false;
  }

  for (const lessonId of lessonMap.keys()) {
    if (!visitState.has(lessonId)) {
      dfs(lessonId);
    }
  }

  for (const nodeId of cycleNodes) {
    const entry = lessonMap.get(nodeId);
    issues.push({
      severity: 'error',
      code: 'CYCLE_DETECTED',
      nodeId,
      unitId: entry?.unitId,
      message: `Prerequisite cycle involves lesson "${entry?.lesson?.title || nodeId}".`,
    });
  }

  // Reachability check (fixed-point from lessons with 0 prerequisites)
  const reachable = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const [lessonId, { lesson }] of lessonMap.entries()) {
      if (reachable.has(lessonId)) continue;
      const prereqs = Array.isArray(lesson.prerequisites) ? lesson.prerequisites : [];
      if (prereqs.every((p) => reachable.has(p))) {
        reachable.add(lessonId);
        changed = true;
      }
    }
  }

  for (const [lessonId, { lesson, unitId }] of lessonMap.entries()) {
    if (!reachable.has(lessonId) && !cycleNodes.has(lessonId)) {
      issues.push({
        severity: 'error',
        code: 'UNREACHABLE_NODE',
        nodeId: lessonId,
        unitId,
        message: `Lesson "${lesson.title || lessonId}" is unreachable because one or more of its prerequisites cannot be satisfied.`,
      });
    }
  }

  const hasErrors = issues.some((issue) => issue.severity === 'error');
  return {
    valid: !hasErrors,
    issues,
  };
}

/**
 * Draft placement status DTO pending backend policy gates (FE-17, SYS-16-23, SYS-60).
 * Placement is diagnostic only: it never awards XP, mastery, or course completion,
 * and declining placement allows approved beginner entry without unlocking advanced prerequisites.
 */
export const placementStatusSchema = z.enum([
  'eligible',
  'skipped',
  'in_progress',
  'completed',
  'reused_evidence',
  'targeted_check',
]);

export const placementStateSchema = z.object({
  status: placementStatusSchema,
  hasPrompted: z.boolean(),
  shouldPromptOnLogin: z.boolean(),
  provisionalLevel: z.enum(['beginner', 'intermediate', 'advanced']).nullable().default(null),
  recommendedStart: z.string().min(1),
  reason: z.string().min(1),
  approvedBeginnerEntry: z.boolean().default(true),
  unlocksAdvancedPrerequisites: z.literal(false).default(false),
  awardsRewards: z.literal(false).default(false),
  awardsMastery: z.literal(false).default(false),
  completesCourse: z.literal(false).default(false),
  targetKeys: z.array(z.string()).default([]),
  samplePassage: z.string().default('asdf jkl; fdsa ;lkj fall ask lad sad flask'),
});

/**
 * Draft course entry check DTO (SYS-60, SYS-61).
 * Distinguishes reused compatible shared evidence, targeted checks, and declined beginner entry.
 */
export const courseEntryCheckSchema = z.object({
  courseId: z.string().min(1),
  status: z.enum([
    'not_needed',
    'reused_evidence',
    'targeted_check',
    'skipped_beginner_only',
    'eligible',
  ]),
  reason: z.string().min(1),
  reusedKeys: z.array(z.string()).default([]),
  missingKeys: z.array(z.string()).default([]),
  canStartBeginnerEntry: z.boolean().default(true),
  unlocksAdvancedPrerequisites: z.literal(false).default(false),
  awardsRewards: z.literal(false).default(false),
});

/**
 * Draft due-review and insufficient-evidence DTOs (FE-17, SYS-16-23).
 * Keeps weak/due keys distinct from keys with insufficient recorded samples.
 */
export const reviewItemStatusSchema = z.enum([
  'weak',
  'due',
  'insufficient_coverage',
]);

export const reviewItemSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  label: z.string().min(1),
  status: reviewItemStatusSchema,
  reason: z.string().min(1),
  accuracy: z.number().min(0).max(100).nullable(),
  latencyMs: z.number().nonnegative().nullable(),
  sampleCount: z.number().int().nonnegative(),
  requiredSamples: z.number().int().positive(),
  dueAt: z.string().nullable().default(null),
  priority: z.enum(['high', 'medium', 'low']).default('medium'),
});

export const reviewQueueResponseSchema = z.object({
  dueItems: z.array(reviewItemSchema),
  insufficientCoverageItems: z.array(reviewItemSchema),
  totalDueCount: z.number().int().nonnegative(),
  recommendedPassage: z.string().default(''),
  reason: z.string().optional(),
});

