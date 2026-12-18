/**
 * Admin course authoring, validation, safe preview, immutable publication,
 * successor draft branching, and archival service for BE-12 (SYS-58, SYS-62, SYS-63).
 */
import {
  adminCourseDetailSchema,
  adminCourseListResponseSchema,
  adminCourseSummarySchema,
} from '@typeflow/shared';
import { transaction } from '../../db/transaction.js';
import { HttpError } from '../../middleware/validate.js';
import { createCourseRepository } from './repository.js';
import { buildEnrollmentPath, normalizeUnits } from './path.js';
import { validateCourseDraft } from './validator.js';

function defaultAuditLogger(event) {
  if (process.env.NODE_ENV !== 'test') {
    console.info(JSON.stringify({ category: 'course-authoring-audit', ...event }));
  }
}

/** Project a CourseVersion + Course row into the admin authoring DTO. */
function toAdminCourseDto(versionRow) {
  const course = versionRow.course;
  const rawUnits = Array.isArray(versionRow.units) ? versionRow.units : [];
  const units = rawUnits.map((unit, uIdx) => {
    const rawLessons = Array.isArray(unit.lessons) ? unit.lessons : [];
    return {
      id: String(unit.id),
      unitIndex: Number.isInteger(unit.unitIndex) ? unit.unitIndex : uIdx + 1,
      title: String(unit.title ?? ''),
      description: String(unit.description ?? ''),
      lessonCount: rawLessons.length,
      lessons: rawLessons.map((lesson, lIdx) => ({
        id: String(lesson.id),
        lessonIndex: Number.isInteger(lesson.lessonIndex) ? lesson.lessonIndex : lIdx + 1,
        title: String(lesson.title ?? ''),
        type: lesson.type || 'lesson',
        keysIntroduced: Array.isArray(lesson.keysIntroduced) ? lesson.keysIntroduced.map(String) : [],
        allowedModes: Array.isArray(lesson.allowedModes) ? lesson.allowedModes.map(String) : ['practice'],
        difficulty: lesson.difficulty || versionRow.level || 'beginner',
        text: String(lesson.text ?? ''),
        contentRef: String(lesson.contentRef ?? ''),
        prerequisites: Array.isArray(lesson.prerequisites) ? lesson.prerequisites.map(String) : [],
        ...(lesson.completionCriteria ? { completionCriteria: lesson.completionCriteria } : {}),
      })),
    };
  });

  const totalUnits = units.length;
  const totalLessons = units.reduce((sum, unit) => sum + unit.lessons.length, 0);

  return {
    id: versionRow.id,
    courseId: course.id,
    versionId: versionRow.id,
    versionLabel: versionRow.versionLabel,
    slug: course.slug,
    title: versionRow.title,
    description: versionRow.description ?? '',
    level: versionRow.level,
    topic: versionRow.topic,
    status: versionRow.status,
    estimatedHours: versionRow.estimatedHours,
    keyFocus: versionRow.keyFocus,
    tags: Array.isArray(versionRow.tags) ? versionRow.tags.map(String) : [],
    prerequisites: Array.isArray(versionRow.prerequisites) ? versionRow.prerequisites.map(String) : [],
    objectives: Array.isArray(versionRow.objectives) ? versionRow.objectives.map(String) : [],
    revision: versionRow.revision,
    updatedAt: versionRow.updatedAt instanceof Date
      ? versionRow.updatedAt.toISOString()
      : String(versionRow.updatedAt ?? ''),
    ...(versionRow.publishedAt
      ? {
          publishedAt:
            versionRow.publishedAt instanceof Date
              ? versionRow.publishedAt.toISOString()
              : String(versionRow.publishedAt),
        }
      : {}),
    units,
    totalUnits,
    totalLessons,
  };
}

/** Derive the next unused semantic successor draft label (e.g. v1.0.0 -> v2.0.0-draft). */
function nextSuccessorLabel(currentLabel, existingLabels = []) {
  const existingSet = new Set(existingLabels);
  const match = String(currentLabel || '').match(/v?(\d+)/i);
  let major = match ? Number.parseInt(match[1], 10) + 1 : 2;
  if (!Number.isFinite(major) || major < 2) major = 2;

  let candidate = `v${major}.0.0-draft`;
  while (existingSet.has(candidate)) {
    major += 1;
    candidate = `v${major}.0.0-draft`;
  }
  return candidate;
}

/**
 * Build admin course authoring and publication operations.
 *
 * @param {object} deps
 * @param {object} deps.database Prisma database client.
 * @param {() => Date} [deps.now] Clock function for deterministic testing.
 * @param {(event: object) => void} [deps.auditLog] Audit sink for material authoring changes.
 * @param {object} [deps.content] Optional content bundle for feasibility checks.
 */
export function createCoursePublicationService({
  database,
  now = () => new Date(),
  auditLog = defaultAuditLogger,
  content = {},
}) {
  const repository = createCourseRepository(database);

  function recordAudit(action, adminUser, versionRow, metadata = {}) {
    auditLog({
      action,
      actorId: adminUser?.id ?? 'unknown',
      courseId: versionRow.courseId ?? versionRow.course?.id,
      versionId: versionRow.id,
      versionLabel: versionRow.versionLabel,
      status: versionRow.status,
      revision: versionRow.revision,
      at: now().toISOString(),
      ...metadata,
    });
  }

  return {
    /** List all drafts, published versions, and archived versions for admins. */
    async list(filters = {}) {
      const rows = await repository.listAdminVersions(filters);
      const courses = rows.map((row) => {
        const dto = toAdminCourseDto(row);
        return adminCourseSummarySchema.parse(dto);
      });
      return adminCourseListResponseSchema.parse({ courses });
    },

    /** Retrieve full detail for a specific draft, published, or archived version. */
    async detail(identifier) {
      const row = await repository.findAdminVersion(identifier);
      if (!row) throw new HttpError(404, 'NOT_FOUND', 'Course version not found');
      const dto = toAdminCourseDto(row);
      return { course: adminCourseDetailSchema.parse(dto) };
    },

    /** Create a new stable course along with its first editable draft version. */
    async createDraft(adminUser, payload) {
      try {
        const created = await transaction(database, async (tx) => {
          const txRepo = createCourseRepository(tx);
          return txRepo.createCourseWithDraft({
            slug: payload.slug,
            versionData: {
              versionLabel: payload.versionLabel || 'v1.0.0-draft',
              title: payload.title,
              description: payload.description ?? '',
              level: payload.level,
              topic: payload.topic,
              status: 'draft',
              estimatedHours: payload.estimatedHours,
              keyFocus: payload.keyFocus,
              tags: payload.tags ?? [],
              prerequisites: payload.prerequisites ?? [],
              objectives: payload.objectives,
              units: payload.units ?? [],
              revision: 1,
            },
          });
        });

        recordAudit('COURSE_DRAFT_CREATED', adminUser, created);
        return { course: adminCourseDetailSchema.parse(toAdminCourseDto(created)) };
      } catch (error) {
        if (error.code === 'P2002') {
          throw new HttpError(409, 'SLUG_EXISTS', 'A course with this slug already exists');
        }
        throw error;
      }
    },

    /**
     * Update an existing draft version with optimistic concurrency protection (SYS-62).
     * Published and archived versions are immutable and reject direct edits.
     */
    async updateDraft(adminUser, identifier, payload) {
      const updated = await transaction(database, async (tx) => {
        const txRepo = createCourseRepository(tx);
        const existing = await txRepo.findAdminVersion(identifier);
        if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Course version not found');

        if (existing.status !== 'draft') {
          throw new HttpError(
            400,
            'IMMUTABLE_VERSION',
            'Published and archived course versions are immutable. Create a successor draft to apply changes.',
          );
        }

        if (!payload.forceSave && existing.revision !== payload.expectedRevision) {
          throw new HttpError(
            409,
            'STALE_EDIT_CONFLICT',
            `Stale edit conflict: draft was updated to revision ${existing.revision}.`,
          );
        }

        return txRepo.updateCourseVersion(existing.id, {
          versionLabel: payload.versionLabel ?? existing.versionLabel,
          title: payload.title,
          description: payload.description ?? '',
          level: payload.level,
          topic: payload.topic,
          estimatedHours: payload.estimatedHours,
          keyFocus: payload.keyFocus,
          tags: payload.tags ?? existing.tags,
          prerequisites: payload.prerequisites ?? [],
          objectives: payload.objectives,
          units: payload.units ?? [],
          revision: existing.revision + 1,
        });
      });

      recordAudit('COURSE_DRAFT_UPDATED', adminUser, updated, {
        forced: Boolean(payload.forceSave),
      });
      return { course: adminCourseDetailSchema.parse(toAdminCourseDto(updated)) };
    },

    /**
     * Validate a draft's graph, prerequisites, objective attainability, and fallback feasibility.
     * Pure validation: performs zero writes and never depends on external LLMs.
     */
    async validate(identifier, draftOverride = null) {
      const target =
        draftOverride && typeof draftOverride === 'object' && Object.keys(draftOverride).length > 0
          ? draftOverride
          : await repository.findAdminVersion(identifier);
      if (!target) throw new HttpError(404, 'NOT_FOUND', 'Course version not found');
      return validateCourseDraft(target, content);
    },

    /**
     * Preview novice or experienced learner path for an authored draft (SYS-63).
     * Performs zero database writes, zero skill mutations, and zero XP/rewards.
     */
    async preview(identifier, { mode = 'novice' } = {}) {
      const existing = await repository.findAdminVersion(identifier);
      if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Course version not found');

      const validation = validateCourseDraft(existing, content);
      const units = normalizeUnits(existing);
      const completedLessonIds = [];
      const placementExemptLessonIds = [];

      if (mode === 'experienced' && units.length > 0) {
        const firstUnitLessons = units[0].lessons || [];
        if (firstUnitLessons[0]) {
          placementExemptLessonIds.push(firstUnitLessons[0].id);
        }
        for (const lesson of firstUnitLessons.slice(1)) {
          completedLessonIds.push(lesson.id);
        }
      }

      const syntheticEnrollment = {
        id: `preview-${existing.id}`,
        status: 'active',
        completedLessonIds,
        placementExemptLessonIds,
        inProgressLessonIds: [],
        objectiveProgress: [],
      };

      const path = buildEnrollmentPath({
        course: existing.course,
        version: existing,
        enrollment: syntheticEnrollment,
      });

      return {
        course: adminCourseDetailSchema.parse(toAdminCourseDto(existing)),
        path,
        validation,
        previewMode: mode,
        isPreview: true,
        awardsRewards: false,
      };
    },

    /**
     * Validate and atomically publish a draft version into an immutable snapshot (SYS-62, SYS-63).
     * Retry-safe: an identical retry after a committed publish returns the published snapshot
     * deterministically instead of corrupting state or creating duplicates.
     */
    async publish(adminUser, identifier, payload = {}) {
      const outcome = await transaction(database, async (tx) => {
        const txRepo = createCourseRepository(tx);
        const existing = await txRepo.findAdminVersion(identifier);
        if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Course version not found');

        const desiredLabel =
          payload.versionLabel ||
          (existing.versionLabel.replace(/-draft$/i, '') || 'v1.0.0');

        // Retry-safe publication: identical retry with the pre-publish revision or label returns cleanly.
        if (existing.status === 'published') {
          const isIdenticalRetry =
            existing.versionLabel === desiredLabel &&
            (payload.expectedRevision === undefined ||
              payload.expectedRevision === existing.revision - 1 ||
              payload.expectedRevision === existing.revision);
          if (isIdenticalRetry) {
            return { version: existing, alreadyPublishedRetry: true };
          }
          throw new HttpError(
            409,
            'ALREADY_PUBLISHED',
            'Course version is already published and immutable.',
          );
        }

        if (existing.status === 'archived') {
          throw new HttpError(
            400,
            'IMMUTABLE_VERSION',
            'Archived versions cannot be published. Branch a successor draft instead.',
          );
        }

        if (
          payload.expectedRevision !== undefined &&
          existing.revision !== payload.expectedRevision
        ) {
          throw new HttpError(
            409,
            'STALE_EDIT_CONFLICT',
            `Stale edit conflict: draft is at revision ${existing.revision}, expected ${payload.expectedRevision}.`,
          );
        }

        const validation = validateCourseDraft(existing, content);
        if (!validation.valid) {
          throw new HttpError(
            422,
            'VALIDATION_FAILED',
            `Course draft failed validation: ${validation.issues
              .filter((issue) => issue.severity === 'error')
              .map((issue) => `[${issue.code}] ${issue.message}`)
              .join('; ')}`,
          );
        }

        try {
          const published = await txRepo.updateCourseVersion(existing.id, {
            status: 'published',
            versionLabel: desiredLabel,
            revision: existing.revision + 1,
            publishedAt: now(),
          });
          return { version: published, alreadyPublishedRetry: false };
        } catch (error) {
          if (error.code === 'P2002') {
            throw new HttpError(
              409,
              'VERSION_LABEL_CONFLICT',
              `Version label "${desiredLabel}" already exists for this course.`,
            );
          }
          throw error;
        }
      });

      if (!outcome.alreadyPublishedRetry) {
        recordAudit('COURSE_VERSION_PUBLISHED', adminUser, outcome.version);
      }

      return {
        course: adminCourseDetailSchema.parse(toAdminCourseDto(outcome.version)),
      };
    },

    /**
     * Branch a new editable successor draft from an immutable published or archived version.
     * Existing published versions and active student enrollments remain untouched (SYS-62).
     */
    async createSuccessorDraft(adminUser, identifier) {
      const successor = await transaction(database, async (tx) => {
        const txRepo = createCourseRepository(tx);
        const source = await txRepo.findAdminVersion(identifier);
        if (!source) throw new HttpError(404, 'NOT_FOUND', 'Source course version not found');

        const existingLabels = await txRepo.listVersionLabels(source.courseId);
        const successorLabel = nextSuccessorLabel(source.versionLabel, existingLabels);

        return txRepo.createCourseVersion(source.courseId, {
          versionLabel: successorLabel,
          title: source.title,
          description: source.description,
          level: source.level,
          topic: source.topic,
          status: 'draft',
          estimatedHours: source.estimatedHours,
          keyFocus: source.keyFocus,
          tags: source.tags,
          prerequisites: source.prerequisites,
          objectives: source.objectives,
          units: source.units,
          revision: 1,
          publishedAt: null,
        });
      });

      recordAudit('COURSE_SUCCESSOR_DRAFT_CREATED', adminUser, successor);
      return { course: adminCourseDetailSchema.parse(toAdminCourseDto(successor)) };
    },

    /**
     * Archive a course version so new student enrollments are rejected while
     * existing learners retain full access to their captured snapshot (SYS-62).
     */
    async archive(adminUser, identifier) {
      const archived = await transaction(database, async (tx) => {
        const txRepo = createCourseRepository(tx);
        const existing = await txRepo.findAdminVersion(identifier);
        if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Course version not found');

        if (existing.status === 'archived') {
          return existing;
        }

        return txRepo.updateCourseVersion(existing.id, {
          status: 'archived',
          revision: existing.revision + 1,
        });
      });

      recordAudit('COURSE_VERSION_ARCHIVED', adminUser, archived);
      return { course: adminCourseDetailSchema.parse(toAdminCourseDto(archived)) };
    },

    /**
     * Permanently delete a course version (and its parent Course if no other
     * versions remain) inside a single transaction, recording an audit log entry.
     */
    async remove(adminUser, identifier) {
      const deleted = await transaction(database, async (tx) => {
        const txRepo = createCourseRepository(tx);
        const existing = await txRepo.findAdminVersion(identifier);
        if (!existing) throw new HttpError(404, 'NOT_FOUND', 'Course version not found');

        await tx.courseEnrollment.deleteMany({
          where: { courseVersionId: existing.id },
        });
        await tx.courseVersion.delete({
          where: { id: existing.id },
        });

        const remainingVersions = await tx.courseVersion.count({
          where: { courseId: existing.courseId },
        });
        let removedParentCourse = false;
        if (remainingVersions === 0) {
          await tx.course.delete({
            where: { id: existing.courseId },
          });
          removedParentCourse = true;
        }

        if (typeof tx.adminAuditLog?.create === 'function') {
          await tx.adminAuditLog.create({
            data: {
              adminId: adminUser?.id ?? null,
              action: 'COURSE_VERSION_DELETED',
              targetType: 'CourseVersion',
              targetId: existing.id,
              details: {
                courseId: existing.courseId,
                slug: existing.course?.slug ?? null,
                versionLabel: existing.versionLabel,
                removedParentCourse,
              },
            },
          });
        }

        return {
          id: existing.id,
          courseId: existing.courseId,
          deleted: true,
          removedParentCourse,
        };
      });

      return deleted;
    },
  };
}
