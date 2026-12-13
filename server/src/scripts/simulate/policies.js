/**
 * Adaptive vs fixed-curriculum policy runners for reproducible BE-23 evaluation (SRS §15).
 *
 * Both policies execute on:
 * - Identical initial key statistics and identical latent typist state.
 * - Identical practice session budget and identical simulated calendar timeline.
 * - Identical real TypeFlow scoring (`scoreSession`), mastery/unlock (`updateKeyEvidence`,
 *   `eligibleUnlocks`), and separate course progress evaluation.
 *
 * They differ ONLY in curriculum selection:
 * - `adaptive`: schedules due spaced reviews (`spacedReview.js`), selects weakness-weighted
 *   focus keys (`selectPracticeFocus` + `keyWeight`), and adapts difficulty (`calculateNextDifficulty`).
 * - `fixed`: rotates linearly through currently unlocked keys with uniform weights (`weight: 1`),
 *   fixed difficulty 1, and no weakness focus or spaced-review scheduling.
 */

import { scoreSession } from '../../modules/scoring/scoreSession.js';
import {
  DEFAULT_ALPHA,
  DEFAULT_LATENCY_CUTOFF_MS,
  DEFAULT_MASTERY_ACCURACY,
  DEFAULT_MASTERY_ATTEMPTS,
  DEFAULT_MASTERY_LATENCY_SAMPLES,
  DEFAULT_MASTERY_SESSIONS,
  DEFAULT_RAW_ACCURACY_GATE,
  DEFAULT_TARGET_WPM,
} from '../../modules/adaptive/defaults.js';
import { eligibleUnlocks, updateKeyEvidence } from '../../modules/adaptive/mastery.js';
import { calculateNextDifficulty } from '../../modules/adaptive/difficulty.js';
import {
  DAY_MS,
  applyReviewOutcome,
  assessReviewSession,
  buildReviewText,
  scheduleInitialReview,
  selectDueReviews,
} from '../../modules/adaptive/spacedReview.js';
import {
  generatePracticeText,
  keyWeight,
  selectPracticeFocus,
} from '../../modules/generation/fallbackGenerator.js';
import {
  applyNeutralDecay,
  createLatentLearner,
  createSeededRng,
  simulateTypingEvents,
} from './typists.js';

/** Letter-only starter key groups matching `server/prisma/content/keygroups.json`. */
export const SIMULATION_KEY_GROUPS = Object.freeze([
  Object.freeze({ id: 1, name: 'Home row', keys: 'asdfjkl', prerequisiteId: null }),
  Object.freeze({ id: 2, name: 'Index reach', keys: 'gh', prerequisiteId: 1 }),
  Object.freeze({ id: 3, name: 'Top row', keys: 'qwertyuiop', prerequisiteId: 2 }),
  Object.freeze({ id: 4, name: 'Bottom row', keys: 'zxcvbnm', prerequisiteId: 3 }),
]);

/**
 * Two separate course lesson tracks evaluated against the same shared user skill profile
 * to verify separate per-course progress tracking (BE-23 Step 2, SYS-61).
 */
export const SIMULATION_COURSES = Object.freeze({
  foundations: Object.freeze([
    { id: 'f-1', requiredKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l'], minAccuracy: 95 },
    { id: 'f-2', requiredKeys: ['g', 'h'], minAccuracy: 95 },
    { id: 'f-3', requiredKeys: ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'], minAccuracy: 95 },
  ]),
  fluency: Object.freeze([
    { id: 'fl-1', requiredKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l', 'g', 'h'], minAccuracy: 96 },
    { id: 'fl-2', requiredKeys: ['z', 'x', 'c', 'v', 'b', 'n', 'm'], minAccuracy: 96 },
  ]),
});

/**
 * Builds the initial KeyStat map (Home row `in_progress`, successor groups `locked`).
 *
 * @returns {Map<string, object>} Per-key statistic rows keyed by character.
 */
function createInitialKeyStats() {
  const stats = new Map();
  for (const group of SIMULATION_KEY_GROUPS) {
    for (const key of group.keys) {
      stats.set(key, {
        key,
        status: group.prerequisiteId === null ? 'in_progress' : 'locked',
        accuracy: null,
        avgMs: null,
        attempts: 0,
        latencySamples: 0,
        sessions: 0,
        reviewStage: 0,
        lastReviewAt: null,
        nextReviewAt: null,
      });
    }
  }
  return stats;
}

/**
 * Evaluates separate course-lesson completion from the shared user skill profile
 * and session accuracy gate without cross-completing unrelated courses.
 *
 * @param {Map<string, object>} keyStats Shared user key statistics.
 * @param {number} sessionRawAccuracy Current session raw accuracy.
 * @param {{ foundations: Set<string>, fluency: Set<string> }} courseProgress Separate enrollment sets.
 */
function updateSeparateCourseProgress(keyStats, sessionRawAccuracy, courseProgress) {
  for (const [courseKey, lessons] of Object.entries(SIMULATION_COURSES)) {
    const completed = courseProgress[courseKey];
    for (const lesson of lessons) {
      if (completed.has(lesson.id)) {
        continue;
      }
      const allKeysReady = lesson.requiredKeys.every((key) => {
        const row = keyStats.get(key);
        return row && (row.status === 'mastered' || (row.attempts >= 15 && (row.accuracy ?? 0) >= lesson.minAccuracy));
      });
      if (allKeysReady && sessionRawAccuracy >= lesson.minAccuracy) {
        completed.add(lesson.id);
      }
      // Sequential lesson progression per course.
      break;
    }
  }
}

/** Equal printable-character budget per session for both adaptive and fixed policies. */
export const DEFAULT_SESSION_CHAR_BUDGET = 100;

/**
 * Adjusts a generated space-separated passage to match an exact target character budget
 * without introducing any character outside the passage's own allowed words.
 * Guarantees both `adaptive` and `fixed` policies practice the exact same character volume.
 *
 * @param {string} baseText Candidate passage.
 * @param {number} targetChars Exact printable character budget.
 * @returns {string} Passage of length `targetChars` (trimmed of trailing spaces).
 */
function normalizePassageBudget(baseText, targetChars) {
  let text = baseText;
  while (text.length < targetChars) {
    text = `${text} ${baseText}`;
  }
  const sliced = text.slice(0, targetChars).trimEnd();
  if (sliced.length === targetChars) {
    return sliced;
  }
  const padChar = [...baseText].find((ch) => ch !== ' ') ?? 'a';
  return sliced + padChar.repeat(targetChars - sliced.length);
}

/**
 * Runs one deterministic multi-session simulation under either `'adaptive'` or `'fixed'` policy.
 *
 * @param {object} params
 * @param {object} params.profile Simulated typist profile.
 * @param {'adaptive'|'fixed'} params.policy Policy under evaluation.
 * @param {number} params.seed Deterministic random seed.
 * @param {number} [params.sessionsBudget=24] Equal number of practice/review sessions.
 * @param {number} [params.charsPerSession=DEFAULT_SESSION_CHAR_BUDGET] Equal characters per session.
 * @param {number} [params.targetWpm=DEFAULT_TARGET_WPM] Captured target WPM.
 * @param {Date} [params.startDate] Explicit starting timestamp.
 * @returns {object} Final learner state, key stats, course progress, and session telemetry.
 */
export function runPolicySimulation({
  profile,
  policy,
  seed,
  sessionsBudget = 24,
  charsPerSession = DEFAULT_SESSION_CHAR_BUDGET,
  targetWpm = DEFAULT_TARGET_WPM,
  startDate = new Date('2026-12-01T12:00:00.000Z'),
}) {
  if (policy !== 'adaptive' && policy !== 'fixed') {
    throw new Error(`Unsupported policy: ${policy}`);
  }

  const textRng = createSeededRng(seed * 31 + 7);
  const typistRng = createSeededRng(seed * 97 + 13);
  const learner = createLatentLearner(profile);
  const keyStats = createInitialKeyStats();
  const courseProgress = {
    foundations: new Set(),
    fluency: new Set(),
  };

  let difficulty = 1;
  let reviewSessionsCount = 0;
  let totalTypedChars = 0;
  let gatePassCount = 0;

  const rules = {
    alpha: DEFAULT_ALPHA,
    accuracyGate: DEFAULT_RAW_ACCURACY_GATE,
    masteryAccuracy: DEFAULT_MASTERY_ACCURACY,
    masteryAttempts: DEFAULT_MASTERY_ATTEMPTS,
    masteryLatencySamples: DEFAULT_MASTERY_LATENCY_SAMPLES,
    masterySessions: DEFAULT_MASTERY_SESSIONS,
    latencyCutoffMs: DEFAULT_LATENCY_CUTOFF_MS,
    targetWpm,
  };

  for (let sessionIndex = 0; sessionIndex < sessionsBudget; sessionIndex += 1) {
    const effectiveNow = new Date(startDate.getTime() + sessionIndex * DAY_MS);
    if (sessionIndex > 0) {
      applyNeutralDecay(learner, 1);
    }

    const allStats = [...keyStats.values()];
    const unlockedRows = allStats.filter((row) => row.status !== 'locked');
    const dueReviews = selectDueReviews(allStats, effectiveNow);

    let mode = 'practice';
    let text;
    let reviewKeys = [];

    if (policy === 'adaptive' && dueReviews.length > 0 && sessionIndex % 3 === 2) {
      mode = 'review';
      reviewKeys = dueReviews.slice(0, 4).map((row) => row.key);
      text = normalizePassageBudget(buildReviewText(reviewKeys, { repeats: 6 }), charsPerSession);
      reviewSessionsCount += 1;
    } else if (policy === 'adaptive') {
      const focusKeys = selectPracticeFocus(unlockedRows, targetWpm, dueReviews, 4);
      const weightedKeys = unlockedRows.map((row) => ({
        key: row.key,
        weight: keyWeight(row, targetWpm),
      }));
      text = normalizePassageBudget(
        generatePracticeText(weightedKeys, textRng, 22, { focusKeys }),
        charsPerSession,
      );
    } else {
      // Fixed curriculum: uniform weights over unlocked keys, no weakness focus, fixed difficulty 1.
      const uniformKeys = unlockedRows.map((row) => ({ key: row.key, weight: 1 }));
      text = normalizePassageBudget(
        generatePracticeText(uniformKeys, textRng, 22, { focusKeys: [] }),
        charsPerSession,
      );
    }

    const { events, finishTimeMs } = simulateTypingEvents(text, learner, typistRng, {
      difficulty: policy === 'adaptive' ? difficulty : 1,
      learn: true,
    });
    totalTypedChars += [...text].length;

    const score = scoreSession({
      text,
      events,
      finishTimeMs,
      rules: {
        ...rules,
        mode,
        pauseAllowed: true,
      },
    });

    const reviewAssessment =
      mode === 'review'
        ? assessReviewSession(score.keyStats, reviewKeys, rules)
        : null;
    const passed =
      mode === 'review'
        ? Boolean(reviewAssessment?.passed)
        : (score.metrics.rawAccuracy ?? 0) >= rules.accuracyGate;
    if (passed) {
      gatePassCount += 1;
    }

    // Update KeyStat evidence via the real pure mastery module.
    for (const [key, sample] of Object.entries(score.keyStats)) {
      const current = keyStats.get(key);
      if (!current || current.status === 'locked') {
        continue;
      }
      const next = updateKeyEvidence(current, sample, { ...rules, passed });
      if (current.status !== 'mastered' && next.status === 'mastered') {
        const initialSchedule = scheduleInitialReview(effectiveNow, rules);
        next.reviewStage = initialSchedule.reviewStage;
        next.lastReviewAt = initialSchedule.lastReviewAt;
        next.nextReviewAt = initialSchedule.nextReviewAt;
      } else {
        next.reviewStage = current.reviewStage;
        next.lastReviewAt = current.lastReviewAt;
        next.nextReviewAt = current.nextReviewAt;
      }
      keyStats.set(key, next);
    }

    // Apply spaced-review outcomes without relocking previously unlocked groups.
    if (mode === 'review' && reviewAssessment) {
      for (const result of reviewAssessment.results) {
        const current = keyStats.get(result.key);
        const transition = applyReviewOutcome(current, result, effectiveNow, rules);
        if (transition.changed && current) {
          keyStats.set(result.key, { ...current, ...transition.next });
        }
      }
    }

    // Unlock successor groups when prerequisites are mastered and gate passed.
    if (passed) {
      const newlyUnlocked = eligibleUnlocks(SIMULATION_KEY_GROUPS, [...keyStats.values()]);
      for (const key of newlyUnlocked) {
        const row = keyStats.get(key);
        if (row && row.status === 'locked') {
          row.status = 'in_progress';
        }
      }
    }

    // Adjust difficulty under adaptive policy only.
    if (policy === 'adaptive' && mode === 'practice') {
      const diffResult = calculateNextDifficulty({
        currentDifficulty: difficulty,
        sessionMetrics: score.metrics,
        rules: { rawAccuracyGate: rules.accuracyGate, targetWpm },
        feasibility: { maxFeasibleLevel: unlockedRows.length >= 16 ? 3 : unlockedRows.length >= 9 ? 2 : 1 },
      });
      difficulty = diffResult.difficulty;
    }

    updateSeparateCourseProgress(keyStats, score.metrics.rawAccuracy ?? 0, courseProgress);
  }

  const finalStats = [...keyStats.values()];
  return {
    profileId: profile.id,
    policy,
    seed,
    sessionsBudget,
    learner,
    keyStats: finalStats,
    masteredKeysCount: finalStats.filter((row) => row.status === 'mastered').length,
    unlockedKeysCount: finalStats.filter((row) => row.status !== 'locked').length,
    reviewSessionsCount,
    totalTypedChars,
    gatePassCount,
    finalDifficulty: difficulty,
    courseProgress: {
      foundationsCompleted: courseProgress.foundations.size,
      foundationsTotal: SIMULATION_COURSES.foundations.length,
      fluencyCompleted: courseProgress.fluency.size,
      fluencyTotal: SIMULATION_COURSES.fluency.length,
    },
  };
}
