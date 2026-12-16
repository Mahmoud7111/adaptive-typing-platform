/**
 * Pure course path preview and resumable enrollment path derivation.
 * Derives ordered units, safe public lesson previews, progression states,
 * and the next recommended beginner/resumable lesson from a captured version.
 */
import { coursePathResponseSchema } from '@typeflow/shared';
import {
  COURSE_EXEMPTION_POLICY_VERSION,
  assessLessonSkillEvidence,
} from './progress.js';

const LESSON_TYPES = new Set(['lesson', 'practice', 'checkpoint', 'review']);

/**
 * Normalize raw unit and lesson JSON from a CourseVersion into sorted,
 * safe public preview objects without exposing draft or internal metadata.
 * @param {object} version CourseVersion record with a `units` JSON array.
 * @returns {Array<object>} Ordered units with sorted safe lesson previews.
 */
export function normalizeUnits(version) {
  const rawUnits = Array.isArray(version?.units) ? version.units : [];
  return [...rawUnits]
    .sort((a, b) => (a.unitIndex ?? 0) - (b.unitIndex ?? 0))
    .map((unit, unitFallbackIndex) => {
      const rawLessons = Array.isArray(unit.lessons) ? unit.lessons : [];
      const lessons = [...rawLessons]
        .sort((a, b) => (a.lessonIndex ?? 0) - (b.lessonIndex ?? 0))
        .map((lesson, lessonFallbackIndex) => ({
          id: String(lesson.id),
          lessonIndex: Number.isInteger(lesson.lessonIndex) ? lesson.lessonIndex : lessonFallbackIndex,
          title: String(lesson.title ?? ''),
          type: LESSON_TYPES.has(lesson.type) ? lesson.type : 'lesson',
          ...(Array.isArray(lesson.keysIntroduced)
            ? { keysIntroduced: lesson.keysIntroduced.map(String) }
            : {}),
        }));

      return {
        id: String(unit.id),
        unitIndex: Number.isInteger(unit.unitIndex) ? unit.unitIndex : unitFallbackIndex,
        title: String(unit.title ?? ''),
        ...(typeof unit.description === 'string' && unit.description.length > 0
          ? { description: unit.description }
          : {}),
        lessonCount: lessons.length,
        lessons,
      };
    });
}

/**
 * Summarize enrollment completion counts and the first unfinished lesson.
 * Empty progress deterministically selects the first lesson in the first unit.
 * @param {object} version Captured CourseVersion record.
 * @param {Array<string>} [completedLessonIds] Saved completed lesson IDs.
 * @returns {object} Progress counts, percentage, and optional currentUnit/currentLesson.
 */
export function summarizeEnrollmentProgress(version, completedLessonIds = []) {
  const units = normalizeUnits(version);
  const completedSet = new Set(Array.isArray(completedLessonIds) ? completedLessonIds : []);
  const allLessons = units.flatMap((unit) => unit.lessons);
  const completedLessonsCount = allLessons.filter((lesson) => completedSet.has(lesson.id)).length;
  const totalLessonsCount = allLessons.length;
  const progressPercent = totalLessonsCount === 0
    ? 0
    : Math.floor((completedLessonsCount / totalLessonsCount) * 100);

  let currentUnit = null;
  let currentLesson = null;

  for (const unit of units) {
    const nextLesson = unit.lessons.find((lesson) => !completedSet.has(lesson.id));
    if (nextLesson) {
      currentUnit = unit;
      currentLesson = nextLesson;
      break;
    }
  }

  return {
    units,
    totalLessonsCount,
    completedLessonsCount,
    progressPercent,
    currentUnit,
    currentLesson,
  };
}

/**
 * Build the validated resumable path DTO for an owned enrollment.
 * Preserves sequential unlocking so empty progress resumes valid beginner work
 * at the first lesson of the first unit.
 * @param {object} params
 * @param {object} params.course Course record.
 * @param {object} params.version Captured CourseVersion snapshot.
 * @param {object} params.enrollment Owned CourseEnrollment record.
 * @returns {object} Validated coursePathResponseSchema payload.
 */
export function buildEnrollmentPath({
  course,
  version,
  enrollment,
  userSkillProfile = null,
  now = null,
  policy = {},
}) {
  const units = normalizeUnits(version);
  const completedSet = new Set(
    Array.isArray(enrollment.completedLessonIds) ? enrollment.completedLessonIds : [],
  );
  const exemptSet = new Set(
    Array.isArray(enrollment.placementExemptLessonIds) ? enrollment.placementExemptLessonIds : [],
  );
  const inProgressSet = new Set(
    Array.isArray(enrollment.inProgressLessonIds) ? enrollment.inProgressLessonIds : [],
  );
  const provenanceByLesson = new Map(
    Array.isArray(enrollment.objectiveProgress)
      ? enrollment.objectiveProgress.map((item) => [item.lessonId, item])
      : [],
  );

  let totalLessonsCount = 0;
  let completedLessonsCount = 0;
  let placementExemptionsCount = 0;
  let nextAction = null;
  let availableAssigned = false;

  const pathUnits = units.map((unit) => {
    let unitCompletedCount = 0;
    let unitExemptCount = 0;
    let unitInProgressCount = 0;
    let unitHasNextAction = false;

    const lessonNodes = unit.lessons.map((lesson) => {
      totalLessonsCount += 1;
      const priorObjective = provenanceByLesson.get(lesson.id);
      const isCompleted = completedSet.has(lesson.id);
      const isExempt =
        !isCompleted &&
        lesson.type !== 'checkpoint' &&
        lesson.type !== 'review' &&
        exemptSet.has(lesson.id);
      const isInProgress = !isCompleted && !isExempt && inProgressSet.has(lesson.id);

      const evidenceAssessment = userSkillProfile
        ? assessLessonSkillEvidence(lesson, userSkillProfile, { ...policy, now })
        : null;

      let status;
      let reason;
      let reasonCode;
      let exemptionPolicy;
      let isNextAction = false;

      if (isCompleted) {
        status = 'completed';
        reason = 'Official server evaluation passed.';
        reasonCode = 'OBJECTIVE_COMPLETED';
        completedLessonsCount += 1;
        unitCompletedCount += 1;
      } else if (isExempt) {
        status = 'placement-exempt';
        reasonCode = 'EXEMPT_VERIFIED_EVIDENCE';
        reason =
          priorObjective?.exemptionPolicy?.reason ??
          'Exempt based on placement diagnostic (verified competence without unearned rewards)';
        exemptionPolicy = priorObjective?.exemptionPolicy ?? {
          policyVersion: COURSE_EXEMPTION_POLICY_VERSION,
          reasonCode: 'EXEMPT_VERIFIED_EVIDENCE',
          reason,
        };
        placementExemptionsCount += 1;
        unitExemptCount += 1;
      } else if (isInProgress) {
        status = 'in-progress';
        unitInProgressCount += 1;
        reason =
          evidenceAssessment && !evidenceAssessment.qualified
            ? evidenceAssessment.reason
            : 'Objective in progress; continue practicing to meet completion targets.';
        reasonCode =
          evidenceAssessment && !evidenceAssessment.qualified
            ? evidenceAssessment.reasonCode
            : 'OBJECTIVE_IN_PROGRESS';
        if (!nextAction) {
          isNextAction = true;
          unitHasNextAction = true;
          nextAction = {
            lessonId: lesson.id,
            unitId: unit.id,
            title: lesson.title,
            type: lesson.type,
            actionLabel: 'Continue lesson',
            reason,
          };
        }
      } else if (!availableAssigned) {
        status = 'available';
        availableAssigned = true;
        const isFreshStart =
          completedSet.size === 0 &&
          exemptSet.size === 0 &&
          inProgressSet.size === 0;
        if (evidenceAssessment && !evidenceAssessment.qualified) {
          reason = evidenceAssessment.reason;
          reasonCode = evidenceAssessment.reasonCode;
        } else {
          reason = isFreshStart
            ? 'Start with the first lesson in this course.'
            : 'Continue with your next unfinished lesson.';
          reasonCode = isFreshStart ? 'READY_FIRST_LESSON' : 'READY_NEXT_LESSON';
        }
        if (!nextAction) {
          isNextAction = true;
          unitHasNextAction = true;
          nextAction = {
            lessonId: lesson.id,
            unitId: unit.id,
            title: lesson.title,
            type: lesson.type,
            actionLabel: isFreshStart ? 'Start lesson' : 'Resume lesson',
            reason,
          };
        }
      } else {
        status = 'locked';
        reason = 'Complete previous lessons to unlock.';
        reasonCode = 'PREREQUISITES_UNMET';
      }

      return {
        id: lesson.id,
        lessonIndex: lesson.lessonIndex,
        title: lesson.title,
        type: lesson.type,
        status,
        ...(reason ? { reason } : {}),
        ...(reasonCode ? { reasonCode } : {}),
        ...(evidenceAssessment ? { evidenceStatus: evidenceAssessment.status } : {}),
        keysIntroduced: lesson.keysIntroduced ?? [],
        ...(priorObjective?.contributingSessionIds
          ? { contributingSessionIds: priorObjective.contributingSessionIds }
          : {}),
        ...(exemptionPolicy ? { exemptionPolicy } : {}),
        isNextAction,
      };
    });

    const finishedInUnit = unitCompletedCount + unitExemptCount;
    let unitStatus = 'locked';
    if (lessonNodes.length > 0 && finishedInUnit === lessonNodes.length) {
      unitStatus = 'completed';
    } else if (finishedInUnit > 0 || unitInProgressCount > 0) {
      unitStatus = 'in-progress';
    } else if (unitHasNextAction) {
      unitStatus = 'available';
    }

    return {
      id: unit.id,
      unitIndex: unit.unitIndex,
      title: unit.title,
      ...(unit.description ? { description: unit.description } : {}),
      status: unitStatus,
      lessonCount: lessonNodes.length,
      completedLessonsCount: unitCompletedCount,
      lessons: lessonNodes,
    };
  });

  const progressPercent = totalLessonsCount === 0
    ? 0
    : Math.floor((completedLessonsCount / totalLessonsCount) * 100);

  return coursePathResponseSchema.parse({
    courseId: course.id,
    courseVersionId: version.id,
    courseTitle: version.title,
    enrollmentId: enrollment.id,
    status: enrollment.status,
    progressPercent,
    completedLessonsCount,
    totalLessonsCount,
    placementExemptionsCount,
    nextAction,
    units: pathUnits,
  });
}
