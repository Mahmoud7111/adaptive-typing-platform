/**
 * Course placement, entry recommendation, and compatible skill evidence transfer.
 * Implements Dev 4's interface for SYS-58, SYS-59, SYS-60, and SYS-61:
 * - Recommends starting lesson based on diagnostic exemptions or beginner entry.
 * - Lessons qualifying for exemption receive status 'placement-exempt' (distinct from 'completed').
 * - Placement alone NEVER completes a course (SYS-60, SYS-64).
 * - Enrolls returning students in new courses by transferring compatible evidence without resetting skill.
 * - Identifies missing, weak, or stale prerequisite skills and recommends targeted entry checks for gaps.
 */

import {
  evaluateAuditableExemption,
  assessLessonSkillEvidence,
  resolveLessonAlphabet,
} from './progress.js';

/**
 * Evaluates whether a course lesson qualifies for placement exemption based on learner skill evidence.
 * Strict boundary: checkpoint lessons can never be exempt from placement alone (SYS-60, SYS-64).
 *
 * @param {Object} lesson Course lesson definition.
 * @param {Object} [userSkillProfile={}] User's shared skill profile with key evidence.
 * @param {Object} [options={}] Evaluation options (`now`, `maxEvidenceAgeMs`, `minAccuracy`, `targetWpm`).
 * @returns {{ exempt: boolean, reason: string, status: string, reasonCode: string, evidenceStatus: string, exemptionPolicy: Object|null }}
 */
export function evaluateLessonExemption(lesson, userSkillProfile = {}, options = {}) {
  const result = evaluateAuditableExemption(lesson, userSkillProfile, options);
  return {
    exempt: result.exempt,
    reason: result.reason,
    status: result.status,
    reasonCode: result.reasonCode,
    evidenceStatus: result.evidenceStatus,
    exemptionPolicy: result.exemptionPolicy,
  };
}

/**
 * Recommends the entry point into a course based on diagnostic decisions and shared skill evidence.
 *
 * @param {Object} params Input parameters.
 * @param {Object} params.course Course definition with units and lessons.
 * @param {Object} params.userSkillProfile Shared per-user skill profile ({ keys: [...] }).
 * @param {Object} [params.placementDecision] Diagnostic placement outcome.
 * @returns {Object} Recommended starting lesson, action label, and exemptions list.
 */
export function recommendCourseEntry({
  course,
  userSkillProfile = {},
  placementDecision = null,
}) {
  const units = course.units ?? [];
  const allLessons = units.flatMap((u) =>
    (u.lessons ?? []).map((l) => ({ ...l, unitId: u.id })),
  );

  if (!allLessons.length) {
    return {
      courseId: course.id,
      startingLessonId: null,
      startingUnitId: null,
      actionLabel: 'Course Unavailable',
      reasonCode: 'EMPTY_COURSE',
      reason: 'No lessons available in this course.',
      exemptLessonIds: [],
      requiresEntryCheck: false,
    };
  }

  const firstLesson = allLessons[0];
  const firstUnit = units[0];

  // 1. Novice or Skipped Placement -> Beginner Entry
  if (!placementDecision || placementDecision.status === 'skipped') {
    return {
      courseId: course.id,
      courseTitle: course.title,
      startingLessonId: firstLesson.id,
      startingUnitId: firstUnit?.id ?? firstLesson.unitId,
      actionLabel: 'Start Lesson',
      reasonCode: 'BEGINNER_ENTRY',
      reason: 'First step on your touch typing journey',
      exemptLessonIds: [],
      requiresEntryCheck: false,
    };
  }

  // 2. Check for unmet course prerequisites
  if (course.prerequisites && course.prerequisites.length > 0) {
    const hasUnmetPrerequisites = course.prerequisites.some((prereq) => {
      // If prerequisite requires prior course or skill
      if (typeof prereq === 'string' && prereq.toLowerCase().includes('foundation')) {
        const completedFoundations = userSkillProfile.completedCourseIds?.includes(
          'c-foundations-01',
        );
        return !completedFoundations;
      }
      return false;
    });

    if (hasUnmetPrerequisites) {
      return {
        courseId: course.id,
        courseTitle: course.title,
        startingLessonId: firstLesson.id,
        startingUnitId: firstUnit?.id ?? firstLesson.unitId,
        actionLabel: 'Review Prerequisites',
        reasonCode: 'PREREQUISITES_UNMET',
        reason: 'Recommended beginner foundation course first to build required keystroke agility.',
        exemptLessonIds: [],
        requiresEntryCheck: true,
      };
    }
  }

  // 3. Evaluate lesson exemptions in sequence
  const exemptLessonIds = [];
  let nextActionLesson = null;

  for (const lesson of allLessons) {
    const evaluation = evaluateLessonExemption(lesson, userSkillProfile);
    if (evaluation.exempt) {
      exemptLessonIds.push(lesson.id);
    } else if (!nextActionLesson) {
      nextActionLesson = lesson;
    }
  }

  const targetLesson = nextActionLesson ?? firstLesson;

  return {
    courseId: course.id,
    courseTitle: course.title,
    startingLessonId: targetLesson.id,
    startingUnitId: targetLesson.unitId,
    actionLabel: exemptLessonIds.length > 0 ? 'Resume Lesson' : 'Start Lesson',
    reasonCode:
      exemptLessonIds.length > 0
        ? 'PLACEMENT_EXEMPTIONS_GRANTED'
        : 'DIAGNOSTIC_EVALUATED',
    reason:
      exemptLessonIds.length > 0
        ? `Exempt based on placement diagnostic (${exemptLessonIds.length} lesson(s) skipped).`
        : 'Diagnostic confirmed starting level.',
    exemptLessonIds,
    requiresEntryCheck: false,
  };
}

/**
 * Transfers shared user skill evidence onto an enrollment's units and lessons path.
 * Retains separate enrollment progress and ensures placement exemptions never award unearned rewards (SYS-60, SYS-61).
 *
 * @param {Object} params Input parameters.
 * @param {Object} params.course Course definition with units and lessons.
 * @param {Object} params.userSkillProfile Shared key evidence profile.
 * @param {Object} [params.enrollment={}] Existing enrollment state.
 * @returns {Object} Structured course path representation.
 */
export function transferSkillToEnrollment({
  course,
  userSkillProfile = {},
  enrollment = {},
  options = {},
}) {
  const units = course.units ?? [];
  const completedSet = new Set(enrollment.completedLessonIds ?? []);
  const inProgressSet = new Set(enrollment.inProgressLessonIds ?? []);
  const provenanceByLesson = new Map(
    (enrollment.objectiveProgress ?? []).map((item) => [item.lessonId, item]),
  );

  let totalLessonsCount = 0;
  let completedLessonsCount = 0;
  let placementExemptionsCount = 0;
  let nextAction = null;

  const mappedUnits = units.map((unit, uIdx) => {
    const lessons = unit.lessons ?? [];
    let unitCompletedCount = 0;
    let unitInProgressCount = 0;

    const mappedLessons = lessons.map((lesson, lIdx) => {
      totalLessonsCount++;
      const isAlreadyCompleted = completedSet.has(lesson.id);
      const priorObjective = provenanceByLesson.get(lesson.id);

      if (isAlreadyCompleted) {
        completedLessonsCount++;
        unitCompletedCount++;
        return {
          ...lesson,
          status: 'completed',
          reason: 'Lesson completed',
          reasonCode: 'OBJECTIVE_COMPLETED',
          allowedAlphabet: resolveLessonAlphabet(lesson, course, options),
          ...(priorObjective?.contributingSessionIds
            ? { contributingSessionIds: priorObjective.contributingSessionIds }
            : {}),
          isNextAction: false,
        };
      }

      // Check placement exemption using auditable policy
      const exemption = evaluateLessonExemption(lesson, userSkillProfile, options);
      if (exemption.exempt) {
        placementExemptionsCount++;
        return {
          ...lesson,
          status: 'placement-exempt',
          reason: exemption.reason,
          reasonCode: exemption.reasonCode,
          evidenceStatus: exemption.evidenceStatus,
          exemptionPolicy: exemption.exemptionPolicy,
          allowedAlphabet: resolveLessonAlphabet(lesson, course, options),
          isNextAction: false,
        };
      }

      const evidence = assessLessonSkillEvidence(lesson, userSkillProfile, options);
      const isInProgress = inProgressSet.has(lesson.id);
      const isAvailable =
        !nextAction &&
        ((uIdx === 0 && lIdx === 0) ||
          unitCompletedCount > 0 ||
          unitInProgressCount > 0 ||
          placementExemptionsCount > 0);

      if (isInProgress) {
        unitInProgressCount++;
        if (!nextAction) {
          nextAction = {
            lessonId: lesson.id,
            unitId: unit.id,
            title: lesson.title,
            type: lesson.type,
            actionLabel: 'Continue Lesson',
            reason: evidence.reason,
          };
        }
        return {
          ...lesson,
          status: 'in-progress',
          reason: evidence.reason,
          reasonCode: evidence.reasonCode,
          evidenceStatus: evidence.status,
          allowedAlphabet: resolveLessonAlphabet(lesson, course, options),
          ...(priorObjective?.contributingSessionIds
            ? { contributingSessionIds: priorObjective.contributingSessionIds }
            : {}),
          isNextAction: nextAction?.lessonId === lesson.id,
        };
      }

      if (isAvailable && !nextAction) {
        const actionReason = evidence.qualified ? 'Ready to start' : evidence.reason;
        const actionLabel =
          evidence.status === 'unknown' || evidence.status === 'stale'
            ? 'Start Entry Check'
            : 'Start Lesson';
        nextAction = {
          lessonId: lesson.id,
          unitId: unit.id,
          title: lesson.title,
          type: lesson.type,
          actionLabel,
          reason: actionReason,
        };
        return {
          ...lesson,
          status: 'available',
          reason: actionReason,
          reasonCode: evidence.qualified ? 'READY_TO_START' : evidence.reasonCode,
          evidenceStatus: evidence.status,
          allowedAlphabet: resolveLessonAlphabet(lesson, course, options),
          isNextAction: true,
        };
      }

      return {
        ...lesson,
        status: 'locked',
        reason: 'Locked: Complete previous lesson first',
        reasonCode: 'PREREQUISITES_UNMET',
        evidenceStatus: evidence.status,
        allowedAlphabet: resolveLessonAlphabet(lesson, course, options),
        isNextAction: false,
      };
    });

    const unitStatus =
      unitCompletedCount === lessons.length && lessons.length > 0
        ? 'completed'
        : unitCompletedCount > 0 || unitInProgressCount > 0 || placementExemptionsCount > 0 || uIdx === 0
          ? 'in-progress'
          : 'locked';

    return {
      ...unit,
      status: unitStatus,
      lessonCount: lessons.length,
      completedLessonsCount: unitCompletedCount,
      lessons: mappedLessons,
    };
  });

  const progressPercent =
    totalLessonsCount > 0
      ? Math.round((completedLessonsCount / totalLessonsCount) * 100)
      : 0;

  return {
    courseId: course.id,
    courseVersionId: course.versionId ?? 'cv-default',
    courseTitle: course.title,
    enrollmentId: enrollment.id ?? 'enr-transferred',
    status: enrollment.status ?? 'active',
    progressPercent,
    completedLessonsCount,
    totalLessonsCount,
    placementExemptionsCount,
    nextAction,
    units: mappedUnits,
  };
}
