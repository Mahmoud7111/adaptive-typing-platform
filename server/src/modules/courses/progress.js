/**
 * Pure course objective evaluation, compatible evidence transfer, and provenance tracking.
 * Implements SRS Section 9.6 and SYS-59, SYS-60, SYS-61, SYS-64:
 * - Evaluates lesson objectives against shared skill evidence and captured course targets.
 * - Keeps locked, available, in-progress, completed, and placement-exempt states distinct.
 * - Enforces course lesson alphabet isolation so global unlocks never widen a lesson's alphabet.
 * - Tracks session provenance so evidence reuse or retries never award duplicate rewards.
 * - Ensures placement alone can never complete checkpoints or courses.
 * - Produces explicit practice/check reasons when shared skill evidence is missing, weak, or stale.
 */

import {
  DEFAULT_RAW_ACCURACY_GATE,
  DEFAULT_TARGET_WPM,
  DEFAULT_LATENCY_MULTIPLIER,
  calculateTargetLatencyMs,
} from '../adaptive/defaults.js';

/** Explicit policy version recorded for auditable course exemptions. */
export const COURSE_EXEMPTION_POLICY_VERSION = 'course-exemption-v1';

/** Default freshness window for shared skill evidence (30 days in ms). */
export const DEFAULT_EVIDENCE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Minimum attempts on a key before shared evidence qualifies for exemption. */
export const MIN_EXEMPTION_KEY_ATTEMPTS = 3;

/**
 * Resolves the permitted typing alphabet for a course lesson.
 * Enforces SYS-61 / SRS 9.6: unrelated global unlocks MUST NOT silently widen a lesson's alphabet.
 *
 * @param {object} lesson Lesson definition with `keysIntroduced` and optional `allowedCharacters`.
 * @param {object} [version] Captured course version snapshot containing ordered units.
 * @param {object} [options={}] Resolution options.
 * @param {boolean} [options.includePriorCourseLessons=true] Include keys introduced by earlier lessons in the same course.
 * @param {boolean} [options.includeSpace=true] Whether space character is permitted for multi-word exercises.
 * @returns {string[]} Sorted unique characters allowed for exercises on this lesson.
 */
export function resolveLessonAlphabet(
  lesson,
  version = null,
  { includePriorCourseLessons = true, includeSpace = true } = {},
) {
  const allowed = new Set();

  if (Array.isArray(lesson?.allowedCharacters) && lesson.allowedCharacters.length > 0) {
    for (const ch of lesson.allowedCharacters) {
      if (typeof ch === 'string' && ch.length === 1) {
        allowed.add(ch);
      }
    }
  } else {
    for (const ch of lesson?.keysIntroduced ?? []) {
      if (typeof ch === 'string' && ch.length === 1) {
        allowed.add(ch);
      }
    }

    if (includePriorCourseLessons && version && Array.isArray(version.units)) {
      const orderedUnits = [...version.units].sort(
        (a, b) => (a.unitIndex ?? 0) - (b.unitIndex ?? 0),
      );
      let foundTarget = false;

      for (const unit of orderedUnits) {
        const orderedLessons = [...(unit.lessons ?? [])].sort(
          (a, b) => (a.lessonIndex ?? 0) - (b.lessonIndex ?? 0),
        );

        for (const item of orderedLessons) {
          if (item.id === lesson?.id) {
            foundTarget = true;
            break;
          }
          for (const ch of item.keysIntroduced ?? []) {
            if (typeof ch === 'string' && ch.length === 1) {
              allowed.add(ch);
            }
          }
        }
        if (foundTarget) {
          break;
        }
      }
    }
  }

  if (includeSpace && allowed.size > 0) {
    allowed.add(' ');
  }

  return [...allowed].sort();
}

/**
 * Resolves numeric timestamp in milliseconds from a Date or ISO string.
 * @param {Date|string|number|null|undefined} value
 * @returns {number|null}
 */
function toEpochMs(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Assesses whether a learner's shared skill profile satisfies a lesson's target keys,
 * accuracy/speed thresholds, and evidence freshness window.
 *
 * Weak, unknown, or stale evidence explicitly returns an actionable practice/check reason.
 *
 * @param {object} lesson Course lesson definition.
 * @param {object} [userSkillProfile={}] Shared user skill profile (`{ keys: [...] }`).
 * @param {object} [options={}] Policy and clock overrides.
 * @param {Date|string|number} [options.now] Explicit evaluation instant.
 * @param {number} [options.maxEvidenceAgeMs] Freshness limit in ms.
 * @param {number} [options.minAccuracy] Minimum accuracy threshold (default from lesson or 95).
 * @param {number} [options.targetWpm] Target WPM (default from lesson or 40).
 * @param {number} [options.minAttempts] Minimum attempts per key (default 3).
 * @param {boolean} [options.requireSpeed=false] Require avgMs evidence to qualify.
 * @returns {{
 *   status: 'unknown'|'weak'|'stale'|'qualified',
 *   qualified: boolean,
 *   reasonCode: string,
 *   reason: string,
 *   missingKeys: string[],
 *   weakKeys: string[],
 *   staleKeys: string[],
 * }}
 */
export function assessLessonSkillEvidence(
  lesson,
  userSkillProfile = {},
  options = {},
) {
  const targetKeys = [...new Set((lesson?.keysIntroduced ?? []).filter((k) => typeof k === 'string' && k.length === 1))];
  if (targetKeys.length === 0) {
    return {
      status: 'qualified',
      qualified: true,
      reasonCode: 'NO_SPECIFIC_KEY_REQUIREMENTS',
      reason: 'Lesson has no unmet key prerequisites; ready to start.',
      missingKeys: [],
      weakKeys: [],
      staleKeys: [],
    };
  }

  const minAccuracy =
    options.minAccuracy ??
    lesson?.completionCriteria?.minAccuracy ??
    DEFAULT_RAW_ACCURACY_GATE;
  const targetWpm =
    options.targetWpm ??
    lesson?.completionCriteria?.targetWpm ??
    DEFAULT_TARGET_WPM;
  const minAttempts = options.minAttempts ?? MIN_EXEMPTION_KEY_ATTEMPTS;
  const maxAllowedLatencyMs =
    calculateTargetLatencyMs(targetWpm) * DEFAULT_LATENCY_MULTIPLIER;
  const maxEvidenceAgeMs = options.maxEvidenceAgeMs ?? DEFAULT_EVIDENCE_MAX_AGE_MS;
  const nowMs = toEpochMs(options.now);

  const keyMap = new Map(
    (userSkillProfile?.keys ?? []).map((entry) => [entry.key, entry]),
  );

  const missingKeys = [];
  const weakKeys = [];
  const staleKeys = [];

  for (const key of targetKeys) {
    const stat = keyMap.get(key);
    if (
      !stat ||
      stat.status === 'locked' ||
      (stat.attempts ?? 0) < minAttempts ||
      stat.accuracy === null ||
      stat.accuracy === undefined
    ) {
      missingKeys.push(key);
      continue;
    }

    const updatedMs = toEpochMs(stat.updatedAt ?? stat.lastAssessedAt);
    const nextReviewMs = toEpochMs(stat.nextReviewAt);
    const isExpired =
      stat.reviewDue === true ||
      (nowMs !== null && updatedMs !== null && nowMs - updatedMs > maxEvidenceAgeMs) ||
      (nowMs !== null && nextReviewMs !== null && nextReviewMs <= nowMs);

    if (isExpired) {
      staleKeys.push(key);
      continue;
    }

    const accuracyTooLow = stat.accuracy < minAccuracy;
    const hasLatency = stat.avgMs !== null && stat.avgMs !== undefined;
    const speedTooSlow = hasLatency && stat.avgMs > maxAllowedLatencyMs;
    const missingRequiredSpeed = options.requireSpeed === true && !hasLatency;

    if (accuracyTooLow || speedTooSlow || missingRequiredSpeed) {
      weakKeys.push(key);
    }
  }

  if (missingKeys.length > 0) {
    return {
      status: 'unknown',
      qualified: false,
      reasonCode: 'MISSING_SKILL_EVIDENCE',
      reason: `Entry check or practice needed to gather evidence for: ${missingKeys.join(', ')}.`,
      missingKeys,
      weakKeys,
      staleKeys,
    };
  }

  if (staleKeys.length > 0) {
    return {
      status: 'stale',
      qualified: false,
      reasonCode: 'STALE_SKILL_EVIDENCE',
      reason: `Prior evidence is stale; complete a check or review for: ${staleKeys.join(', ')}.`,
      missingKeys,
      weakKeys,
      staleKeys,
    };
  }

  if (weakKeys.length > 0) {
    return {
      status: 'weak',
      qualified: false,
      reasonCode: 'WEAK_SKILL_EVIDENCE',
      reason: `Practice weak keys (${weakKeys.join(', ')}) to meet ${minAccuracy}% accuracy and ${targetWpm} WPM targets.`,
      missingKeys,
      weakKeys,
      staleKeys,
    };
  }

  return {
    status: 'qualified',
    qualified: true,
    reasonCode: 'QUALIFIED_SKILL_EVIDENCE',
    reason: 'Shared skill evidence meets captured course accuracy, speed, and freshness targets.',
    missingKeys,
    weakKeys,
    staleKeys,
  };
}

/**
 * Evaluates whether a lesson qualifies for an auditable placement exemption.
 * Assessment checkpoints and reviews can NEVER be placement-exempt (SYS-60, SYS-64).
 *
 * @param {object} lesson Lesson definition.
 * @param {object} [userSkillProfile={}] Shared skill profile.
 * @param {object} [options={}] Evaluation options (`now`, `maxEvidenceAgeMs`, `allowExemptions`).
 * @returns {{
 *   exempt: boolean,
 *   status: 'locked'|'available'|'placement-exempt',
 *   reasonCode: string,
 *   reason: string,
 *   evidenceStatus: 'unknown'|'weak'|'stale'|'qualified',
 *   exemptionPolicy: object|null,
 * }}
 */
export function evaluateAuditableExemption(
  lesson,
  userSkillProfile = {},
  options = {},
) {
  if (lesson?.type === 'checkpoint' || lesson?.type === 'review') {
    return {
      exempt: false,
      status: 'locked',
      reasonCode: 'EXEMPTION_BLOCKED_CHECKPOINT',
      reason: 'Assessment checkpoints require verified live completion.',
      evidenceStatus: 'unknown',
      exemptionPolicy: null,
    };
  }

  const keysIntroduced = lesson?.keysIntroduced ?? [];
  if (keysIntroduced.length === 0) {
    return {
      exempt: false,
      status: 'available',
      reasonCode: 'NO_SPECIFIC_KEY_REQUIREMENTS',
      reason: 'Lesson introduces no specific key group.',
      evidenceStatus: 'qualified',
      exemptionPolicy: null,
    };
  }

  const assessment = assessLessonSkillEvidence(lesson, userSkillProfile, options);
  const evaluatedAt =
    options.now instanceof Date
      ? options.now.toISOString()
      : typeof options.now === 'string'
        ? options.now
        : undefined;

  if (assessment.qualified && options.allowExemptions !== false) {
    const reason =
      'Exempt based on placement diagnostic (verified competence without unearned rewards)';
    return {
      exempt: true,
      status: 'placement-exempt',
      reasonCode: 'EXEMPT_VERIFIED_EVIDENCE',
      reason,
      evidenceStatus: assessment.status,
      exemptionPolicy: {
        policyVersion: COURSE_EXEMPTION_POLICY_VERSION,
        reasonCode: 'EXEMPT_VERIFIED_EVIDENCE',
        reason,
        ...(evaluatedAt ? { evaluatedAt } : {}),
      },
    };
  }

  return {
    exempt: false,
    status: 'available',
    reasonCode: assessment.reasonCode,
    reason: assessment.qualified
      ? 'Prerequisites met; lesson ready to start.'
      : assessment.reason,
    evidenceStatus: assessment.status,
    exemptionPolicy: null,
  };
}

/**
 * Evaluates a single lesson objective completion update given a replayed session outcome.
 * Keeps exercise attempt results distinct from full lesson completion (SRS 9.6).
 *
 * @param {object} lesson Target lesson definition.
 * @param {object} score Replayed server score (`{ metrics, inserts }`).
 * @param {object|null} [priorObjective=null] Existing minimal provenance record for this lesson.
 * @param {object} [options={}] Session metadata and policy overrides.
 * @param {string} [options.sessionId] Server session identifier.
 * @param {string} [options.mode='lesson'] Session mode (`placement`, `lesson`, `practice`, `review`).
 * @param {Date|string} [options.now] Evaluation timestamp.
 * @param {number} [options.accuracyGate=95] Captured accuracy gate.
 * @returns {{
 *   completedNow: boolean,
 *   status: 'in-progress'|'completed',
 *   passed: boolean,
 *   reasonCode: string,
 *   reason: string,
 *   objective: object,
 * }}
 */
export function evaluateObjectiveCompletion(
  lesson,
  score,
  priorObjective = null,
  options = {},
) {
  const mode = options.mode ?? 'lesson';
  const sessionId = options.sessionId ?? null;
  const evaluatedAt =
    options.now instanceof Date
      ? options.now.toISOString()
      : typeof options.now === 'string'
        ? options.now
        : null;

  const priorSessions = Array.isArray(priorObjective?.contributingSessionIds)
    ? priorObjective.contributingSessionIds
    : [];
  const attempts = (priorObjective?.attempts ?? 0) + 1;
  const contributingSessionIds =
    sessionId && !priorSessions.includes(sessionId)
      ? [...priorSessions, sessionId]
      : [...priorSessions];

  const rawAccuracy = score?.metrics?.rawAccuracy ?? null;
  const netWpm = score?.metrics?.netWpm ?? null;

  const bestAccuracy =
    rawAccuracy !== null &&
    (priorObjective?.bestAccuracy === null ||
      priorObjective?.bestAccuracy === undefined ||
      rawAccuracy > priorObjective.bestAccuracy)
      ? rawAccuracy
      : (priorObjective?.bestAccuracy ?? null);

  const bestNetWpm =
    netWpm !== null &&
    (priorObjective?.bestNetWpm === null ||
      priorObjective?.bestNetWpm === undefined ||
      netWpm > priorObjective.bestNetWpm)
      ? netWpm
      : (priorObjective?.bestNetWpm ?? null);

  // Placement alone never completes a lesson or checkpoint (SYS-60, SYS-64)
  if (mode === 'placement') {
    const status =
      priorObjective?.status === 'completed' ? 'completed' : 'in-progress';
    return {
      completedNow: false,
      status,
      passed: false,
      reasonCode: 'PLACEMENT_CANNOT_COMPLETE_OBJECTIVE',
      reason: 'Placement attempts provide diagnostic evidence only and cannot complete objectives.',
      objective: {
        lessonId: lesson.id,
        status,
        contributingSessionIds,
        attempts,
        passedSessions: priorObjective?.passedSessions ?? 0,
        bestAccuracy,
        bestNetWpm,
        lastEvaluatedAt: evaluatedAt,
        exemptionPolicy: priorObjective?.exemptionPolicy ?? null,
      },
    };
  }

  const requiredAccuracy =
    lesson?.completionCriteria?.minAccuracy ??
    options.accuracyGate ??
    DEFAULT_RAW_ACCURACY_GATE;
  const requiredNetWpm = lesson?.completionCriteria?.targetWpm ?? null;
  const requiredPassedSessions =
    lesson?.completionCriteria?.minSessions ?? 1;

  const accuracyMet = rawAccuracy !== null && rawAccuracy >= requiredAccuracy;
  const speedMet =
    requiredNetWpm === null || (netWpm !== null && netWpm >= requiredNetWpm);
  const sessionPassed = accuracyMet && speedMet;

  const passedSessions =
    (priorObjective?.passedSessions ?? 0) + (sessionPassed ? 1 : 0);

  const alreadyCompleted = priorObjective?.status === 'completed';
  const meetsSessionCount = passedSessions >= requiredPassedSessions;
  const completedNow = !alreadyCompleted && sessionPassed && meetsSessionCount;
  const status = alreadyCompleted || completedNow ? 'completed' : 'in-progress';

  let reasonCode = 'OBJECTIVE_IN_PROGRESS';
  let reason = `Practice continued (${Math.round(rawAccuracy ?? 0)}% accuracy).`;

  if (alreadyCompleted || completedNow) {
    reasonCode = 'OBJECTIVE_COMPLETED';
    reason = 'Lesson objective passed official server evaluation.';
  } else if (!accuracyMet) {
    reasonCode = 'ACCURACY_BELOW_TARGET';
    reason = `Raw accuracy (${Math.round(rawAccuracy ?? 0)}%) is below required ${requiredAccuracy}%.`;
  } else if (!speedMet) {
    reasonCode = 'SPEED_BELOW_TARGET';
    reason = `Net speed (${Math.round(netWpm ?? 0)} WPM) is below required ${requiredNetWpm} WPM.`;
  } else if (!meetsSessionCount) {
    reasonCode = 'MORE_SESSIONS_REQUIRED';
    reason = `Passed ${passedSessions} of ${requiredPassedSessions} required sessions for completion.`;
  }

  return {
    completedNow,
    status,
    passed: sessionPassed,
    reasonCode,
    reason,
    objective: {
      lessonId: lesson.id,
      status,
      contributingSessionIds,
      attempts,
      passedSessions,
      bestAccuracy,
      bestNetWpm,
      lastEvaluatedAt: evaluatedAt,
      exemptionPolicy: null,
    },
  };
}

/**
 * Determines whether a course enrollment is genuinely completed.
 * Requires every lesson to be `completed` or `placement-exempt`, every checkpoint
 * explicitly `completed`, and at least one non-placement completed lesson (SYS-60, SYS-64).
 *
 * @param {Array<{ type: string, status: string }>} lessonStates Evaluated lesson statuses.
 * @returns {boolean} True when course completion requirements are fully satisfied.
 */
export function isCourseCompleted(lessonStates = []) {
  if (!Array.isArray(lessonStates) || lessonStates.length === 0) {
    return false;
  }

  const allFinished = lessonStates.every(
    (lesson) =>
      lesson.status === 'completed' || lesson.status === 'placement-exempt',
  );
  if (!allFinished) {
    return false;
  }

  const checkpointsCompleted = lessonStates
    .filter((lesson) => lesson.type === 'checkpoint')
    .every((lesson) => lesson.status === 'completed');
  if (!checkpointsCompleted) {
    return false;
  }

  const hasVerifiedCompletion = lessonStates.some(
    (lesson) => lesson.status === 'completed',
  );
  return hasVerifiedCompletion;
}

/**
 * Evaluates full course enrollment objectives from shared skill evidence without
 * leaking completion across enrollments or mutating shared skill estimates.
 *
 * @param {object} params
 * @param {object} params.course Course metadata (`id`).
 * @param {object} params.version Captured course version (`id`, `units`, `objectives`).
 * @param {object} params.enrollment Owned enrollment (`id`, `completedLessonIds`, `placementExemptLessonIds`, `inProgressLessonIds`, `objectiveProgress`).
 * @param {object} [params.userSkillProfile={}] Shared per-user key evidence.
 * @param {object} [params.options={}] Evaluation options (`now`, `maxEvidenceAgeMs`).
 * @returns {object} Validated course objective evaluation summary with minimal provenance.
 */
export function evaluateCourseProgress({
  course,
  version,
  enrollment,
  userSkillProfile = {},
  options = {},
}) {
  const rawUnits = Array.isArray(version?.units) ? version.units : [];
  const orderedUnits = [...rawUnits].sort(
    (a, b) => (a.unitIndex ?? 0) - (b.unitIndex ?? 0),
  );
  const allLessons = orderedUnits.flatMap((unit) =>
    [...(unit.lessons ?? [])].sort(
      (a, b) => (a.lessonIndex ?? 0) - (b.lessonIndex ?? 0),
    ),
  );

  const completedSet = new Set(enrollment?.completedLessonIds ?? []);
  const exemptSet = new Set(enrollment?.placementExemptLessonIds ?? []);
  const inProgressSet = new Set(enrollment?.inProgressLessonIds ?? []);
  const provenanceByLesson = new Map(
    (enrollment?.objectiveProgress ?? []).map((item) => [item.lessonId, item]),
  );

  const evaluatedLessons = [];
  const objectives = [];
  let hasNextAvailable = false;

  for (const lesson of allLessons) {
    const existingProvenance = provenanceByLesson.get(lesson.id);
    const isCompleted = completedSet.has(lesson.id);
    const isExempt =
      !isCompleted &&
      lesson.type !== 'checkpoint' &&
      lesson.type !== 'review' &&
      exemptSet.has(lesson.id);
    const isInProgress = !isCompleted && !isExempt && inProgressSet.has(lesson.id);

    let status;
    let exemptionPolicy = existingProvenance?.exemptionPolicy ?? null;

    if (isCompleted) {
      status = 'completed';
    } else if (isExempt) {
      status = 'placement-exempt';
      if (!exemptionPolicy) {
        exemptionPolicy = {
          policyVersion: COURSE_EXEMPTION_POLICY_VERSION,
          reasonCode: 'EXEMPT_VERIFIED_EVIDENCE',
          reason: 'Exempt based on placement diagnostic (verified competence without unearned rewards)',
        };
      }
    } else if (isInProgress) {
      status = 'in-progress';
    } else if (!hasNextAvailable) {
      const prereqIds = Array.isArray(lesson.prerequisiteLessonIds)
        ? lesson.prerequisiteLessonIds
        : [];
      const prereqsMet = prereqIds.every(
        (id) => completedSet.has(id) || exemptSet.has(id),
      );
      if (prereqsMet) {
        status = 'available';
        hasNextAvailable = true;
      } else {
        status = 'locked';
      }
    } else {
      status = 'locked';
    }

    const evidenceAssessment = assessLessonSkillEvidence(
      lesson,
      userSkillProfile,
      options,
    );

    evaluatedLessons.push({
      id: lesson.id,
      type: lesson.type ?? 'lesson',
      status,
      evidenceStatus: evidenceAssessment.status,
      reasonCode: evidenceAssessment.reasonCode,
      reason: evidenceAssessment.reason,
    });

    objectives.push({
      lessonId: lesson.id,
      status,
      contributingSessionIds: existingProvenance?.contributingSessionIds ?? [],
      attempts: existingProvenance?.attempts ?? 0,
      passedSessions: existingProvenance?.passedSessions ?? (isCompleted ? 1 : 0),
      bestAccuracy: existingProvenance?.bestAccuracy ?? null,
      bestNetWpm: existingProvenance?.bestNetWpm ?? null,
      lastEvaluatedAt: existingProvenance?.lastEvaluatedAt ?? null,
      exemptionPolicy,
    });
  }

  const completedLessonsCount = evaluatedLessons.filter(
    (l) => l.status === 'completed',
  ).length;
  const placementExemptionsCount = evaluatedLessons.filter(
    (l) => l.status === 'placement-exempt',
  ).length;
  const checkpoints = evaluatedLessons.filter((l) => l.type === 'checkpoint');
  const checkpointCompletedCount = checkpoints.filter(
    (l) => l.status === 'completed',
  ).length;

  return {
    courseId: course?.id ?? version?.courseId ?? 'unknown-course',
    courseVersionId: version?.id ?? enrollment?.courseVersionId ?? 'unknown-version',
    enrollmentId: enrollment?.id ?? 'unknown-enrollment',
    courseCompleted: isCourseCompleted(evaluatedLessons),
    completedLessonsCount,
    placementExemptionsCount,
    totalLessonsCount: evaluatedLessons.length,
    checkpointCompletedCount,
    checkpointTotalCount: checkpoints.length,
    objectives,
  };
}

/**
 * Computes the atomic course progression effect for a completed session submission.
 * Enforces:
 * - Idempotent duplicate-session detection (no double completion or double reward).
 * - Evidence reuse across courses never grants a second session reward.
 * - Placement sessions never complete lessons, checkpoints, or courses.
 * - Lesson alphabet remains bounded to the lesson definition.
 *
 * @param {object} params
 * @param {object} params.course Course record.
 * @param {object} params.version Captured CourseVersion snapshot.
 * @param {object} params.enrollment Owned CourseEnrollment record.
 * @param {object} params.session Current TypingSession (`{ id, mode }`).
 * @param {object} params.score Replayed official score (`{ metrics, inserts }`).
 * @param {object} [params.userSkillProfile={}] Shared user skill profile.
 * @param {string[]} [params.rewardedSessionIds=[]] Session IDs that already received rewards.
 * @param {Date|string} [params.now] Explicit timestamp.
 * @param {object} [params.policy={}] Captured policy rules (`accuracyGate`).
 * @returns {object} Course objective update, updated enrollment arrays, and reward eligibility.
 */
export function evaluateCourseSessionEffect({
  course,
  version,
  enrollment,
  session,
  score,
  userSkillProfile = {},
  rewardedSessionIds = [],
  now = new Date(),
  policy = {},
}) {
  const orderedUnits = [...(version?.units ?? [])].sort(
    (a, b) => (a.unitIndex ?? 0) - (b.unitIndex ?? 0),
  );
  const allLessons = orderedUnits.flatMap((unit) =>
    [...(unit.lessons ?? [])].sort(
      (a, b) => (a.lessonIndex ?? 0) - (b.lessonIndex ?? 0),
    ),
  );

  const lesson = allLessons.find((item) => item.id === session?.lessonId);
  if (!lesson) {
    throw new Error(`Lesson ${session?.lessonId} not found in course version ${version?.id}`);
  }

  const provenanceList = Array.isArray(enrollment?.objectiveProgress)
    ? enrollment.objectiveProgress
    : [];
  const priorObjective =
    provenanceList.find((item) => item.lessonId === lesson.id) ?? null;

  const alreadyRecordedInEnrollment = Boolean(
    session?.id &&
      priorObjective?.contributingSessionIds?.includes(session.id),
  );
  const alreadyRewarded = Boolean(
    session?.id && rewardedSessionIds.includes(session.id),
  );

  // Idempotent return when retrying an already recorded session (no duplicate rewards or edits)
  if (alreadyRecordedInEnrollment) {
    const unchangedProgress = evaluateCourseProgress({
      course,
      version,
      enrollment,
      userSkillProfile,
      options: { now },
    });
    return {
      alreadyRecorded: true,
      duplicateRewardBlocked: true,
      rewardEligible: false,
      lessonId: lesson.id,
      lessonAlphabet: resolveLessonAlphabet(lesson, version),
      objectiveResult: {
        completedNow: false,
        status: priorObjective.status,
        passed: priorObjective.passedSessions > 0,
        reasonCode: 'SESSION_ALREADY_RECORDED',
        reason: 'Session was already evaluated for this objective; preserving saved progress without duplicate rewards.',
        objective: priorObjective,
      },
      completedLessonIds: [...(enrollment?.completedLessonIds ?? [])],
      inProgressLessonIds: [...(enrollment?.inProgressLessonIds ?? [])],
      placementExemptLessonIds: [...(enrollment?.placementExemptLessonIds ?? [])],
      objectiveProgress: provenanceList,
      courseEvaluation: unchangedProgress,
    };
  }

  const objectiveResult = evaluateObjectiveCompletion(
    lesson,
    score,
    priorObjective,
    {
      sessionId: session?.id,
      mode: session?.mode ?? 'lesson',
      now,
      accuracyGate: policy.accuracyGate ?? DEFAULT_RAW_ACCURACY_GATE,
    },
  );

  const completedSet = new Set(enrollment?.completedLessonIds ?? []);
  const inProgressSet = new Set(enrollment?.inProgressLessonIds ?? []);
  const exemptSet = new Set(enrollment?.placementExemptLessonIds ?? []);

  if (objectiveResult.status === 'completed') {
    completedSet.add(lesson.id);
    inProgressSet.delete(lesson.id);
    exemptSet.delete(lesson.id);
  } else if (objectiveResult.status === 'in-progress' && !completedSet.has(lesson.id)) {
    inProgressSet.add(lesson.id);
  }

  const nextProvenance = [
    ...provenanceList.filter((item) => item.lessonId !== lesson.id),
    objectiveResult.objective,
  ];

  const nextEnrollment = {
    ...enrollment,
    completedLessonIds: [...completedSet],
    inProgressLessonIds: [...inProgressSet],
    placementExemptLessonIds: [...exemptSet],
    objectiveProgress: nextProvenance,
  };

  const courseEvaluation = evaluateCourseProgress({
    course,
    version,
    enrollment: nextEnrollment,
    userSkillProfile,
    options: { now },
  });

  const isPlacementOrTransfer =
    session?.mode === 'placement' || session?.isTransferredEvidence === true;

  const rewardEligible =
    !isPlacementOrTransfer && !alreadyRewarded && !alreadyRecordedInEnrollment;

  return {
    alreadyRecorded: false,
    duplicateRewardBlocked: alreadyRewarded || isPlacementOrTransfer,
    rewardEligible,
    lessonId: lesson.id,
    lessonAlphabet: resolveLessonAlphabet(lesson, version),
    objectiveResult,
    completedLessonIds: nextEnrollment.completedLessonIds,
    inProgressLessonIds: nextEnrollment.inProgressLessonIds,
    placementExemptLessonIds: nextEnrollment.placementExemptLessonIds,
    objectiveProgress: nextProvenance,
    courseEvaluation,
  };
}
