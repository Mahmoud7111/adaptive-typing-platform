/**
 * Pure user-level spaced-review scheduling, due-date ordering, and outcome evaluation.
 *
 * Implements SRS sections 9.1, 9.3, and 9.6 (SYS-21–23, SYS-61) and Decision 0012:
 * - Pure module: never reads Date.now(), Math.random(), environment variables, or the database.
 * - Uses explicit effective time (`effectiveNow`) and explicit policy/settings inputs.
 * - Approved interval sequence: [1, 3, 7, 14, 30] days, repeating at 30 days after the final stage.
 * - Per-key review gate: >= 5 attempts and >= 3 eligible latency samples to be assessable;
 *   >= 97% raw accuracy and mean eligible latency <= 1.2 * captured target latency to pass.
 * - Insufficient coverage holds stage and due schedule unchanged.
 * - Failure returns the key to `in_progress` and clears its schedule without relocking any group.
 * - One shared user-level review schedule serves both standalone and compatible course reviews.
 */

import {
  DEFAULT_REVIEW_INTERVALS_DAYS,
  DEFAULT_REVIEW_MIN_ATTEMPTS,
  DEFAULT_REVIEW_MIN_LATENCY_SAMPLES,
  DEFAULT_REVIEW_PASS_ACCURACY,
  DEFAULT_REVIEW_PASS_LATENCY_MULTIPLIER,
  DEFAULT_TARGET_WPM,
  calculateTargetLatencyMs,
  resolveAdaptiveConfig,
} from './defaults.js';

/** Milliseconds in one 24-hour review interval day. */
export const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Normalizes an explicit effective timestamp into a validated Date instance.
 * Refuses missing or invalid timestamps so pure callers never depend on hidden wall clocks.
 *
 * @param {Date|number|string} effectiveNow Explicit effective timestamp.
 * @returns {Date} Valid Date instance representing the effective time.
 * @throws {TypeError} When effectiveNow is missing or invalid.
 */
export function toEffectiveDate(effectiveNow) {
  if (effectiveNow instanceof Date) {
    if (!Number.isFinite(effectiveNow.getTime())) {
      throw new TypeError('effectiveNow must be a valid Date');
    }
    return new Date(effectiveNow.getTime());
  }

  if (typeof effectiveNow === 'number' || typeof effectiveNow === 'string') {
    const parsed = new Date(effectiveNow);
    if (!Number.isFinite(parsed.getTime())) {
      throw new TypeError('effectiveNow must be a valid timestamp');
    }
    return parsed;
  }

  throw new TypeError('effectiveNow is required for spaced-review calculations');
}

/**
 * Resolves the review interval schedule in days from caller configuration.
 *
 * @param {Object} [config={}] Adaptive or session policy overrides.
 * @returns {ReadonlyArray<number>} Non-empty ordered array of positive day intervals.
 */
function resolveIntervals(config = {}) {
  const configured = config?.reviewIntervalsDays;
  if (
    Array.isArray(configured) &&
    configured.length > 0 &&
    configured.every((days) => Number.isFinite(days) && days > 0)
  ) {
    return configured;
  }
  return DEFAULT_REVIEW_INTERVALS_DAYS;
}

/**
 * Determines whether a single user key statistic is currently due for spaced review (SYS-23).
 * Only `mastered` keys with a non-null `nextReviewAt <= effectiveNow` are due.
 *
 * @param {Object|null|undefined} keyStat User key statistic record.
 * @param {Date|number|string} effectiveNow Explicit effective timestamp.
 * @returns {boolean} True when the key is mastered and due at or before effectiveNow.
 */
export function isKeyReviewDue(keyStat, effectiveNow) {
  if (!keyStat || keyStat.status !== 'mastered' || keyStat.nextReviewAt == null) {
    return false;
  }

  const effectiveMs = toEffectiveDate(effectiveNow).getTime();
  const dueMs = new Date(keyStat.nextReviewAt).getTime();
  if (!Number.isFinite(dueMs)) {
    return false;
  }

  return dueMs <= effectiveMs;
}

/**
 * Selects all user-level due review keys ordered from most-overdue to least-overdue,
 * breaking ties lexicographically by key.
 *
 * When `allowedKeys` is supplied (e.g. a course lesson's resolved alphabet), selection is
 * restricted to keys within that compatible set so unrelated global unlocks never widen a
 * course assignment's alphabet (SYS-61).
 *
 * @param {Array<Object>} keyStats User key statistics rows.
 * @param {Date|number|string} effectiveNow Explicit effective timestamp.
 * @param {Object} [options={}] Optional filtering and limit parameters.
 * @param {Iterable<string>|null} [options.allowedKeys=null] Optional compatible key set.
 * @param {number|null} [options.limit=null] Optional maximum number of due keys to return.
 * @returns {Array<Object>} Sorted array of due key statistic rows.
 */
export function selectDueReviews(
  keyStats = [],
  effectiveNow,
  { allowedKeys = null, limit = null } = {},
) {
  const effectiveDate = toEffectiveDate(effectiveNow);
  const allowedSet = allowedKeys ? new Set(allowedKeys) : null;

  const due = (Array.isArray(keyStats) ? keyStats : [])
    .filter((row) => {
      if (!isKeyReviewDue(row, effectiveDate)) {
        return false;
      }
      if (allowedSet && !allowedSet.has(row.key)) {
        return false;
      }
      return true;
    })
    .sort((left, right) => {
      const leftDueMs = new Date(left.nextReviewAt).getTime();
      const rightDueMs = new Date(right.nextReviewAt).getTime();
      if (leftDueMs !== rightDueMs) {
        return leftDueMs - rightDueMs;
      }
      return String(left.key).localeCompare(String(right.key));
    });

  if (Number.isInteger(limit) && limit >= 0) {
    return due.slice(0, limit);
  }

  return due;
}

/**
 * Computes the initial spaced-review schedule when a key transitions to `mastered`.
 * Sets stage 0 and schedules the first review after the first approved interval (1 day).
 *
 * @param {Date|number|string} effectiveNow Explicit timestamp when mastery was achieved.
 * @param {Object} [config={}] Optional policy overrides.
 * @returns {{ reviewStage: number, lastReviewAt: null, nextReviewAt: Date }} Initial schedule fields.
 */
export function scheduleInitialReview(effectiveNow, config = {}) {
  const effectiveMs = toEffectiveDate(effectiveNow).getTime();
  const intervals = resolveIntervals(config);
  const firstIntervalDays = intervals[0];

  return {
    reviewStage: 0,
    lastReviewAt: null,
    nextReviewAt: new Date(effectiveMs + firstIntervalDays * DAY_MS),
  };
}

/**
 * Evaluates a single key's replayed review-session evidence against SRS 9.3 thresholds.
 * Comparisons use unrounded raw accuracy and mean eligible latency (SRS 8.2, 9.3).
 *
 * @param {string} key Character key under review.
 * @param {Object|null|undefined} sample Replayed session sample `{ attempts, errors, totalMs, timed }`.
 * @param {Object} [rules={}] Captured session rules including `targetWpm` and optional review bounds.
 * @returns {Object} Structured per-key review assessment.
 */
export function assessKeyReview(key, sample, rules = {}) {
  const resolved = resolveAdaptiveConfig({
    targetWpm: rules.targetWpm ?? DEFAULT_TARGET_WPM,
    reviewMinAttempts: rules.reviewMinAttempts ?? DEFAULT_REVIEW_MIN_ATTEMPTS,
    reviewMinLatencySamples:
      rules.reviewMinLatencySamples ?? DEFAULT_REVIEW_MIN_LATENCY_SAMPLES,
    reviewPassAccuracy: rules.reviewPassAccuracy ?? DEFAULT_REVIEW_PASS_ACCURACY,
    reviewPassLatencyMultiplier:
      rules.reviewPassLatencyMultiplier ?? DEFAULT_REVIEW_PASS_LATENCY_MULTIPLIER,
  });

  const attempts = sample?.attempts ?? 0;
  const errors = sample?.errors ?? 0;
  const timed = sample?.timed ?? 0;
  const totalMs = sample?.totalMs ?? 0;

  const assessable =
    attempts >= resolved.reviewMinAttempts &&
    timed >= resolved.reviewMinLatencySamples;

  const rawAccuracy =
    attempts > 0 ? ((attempts - errors) / attempts) * 100 : null;
  const meanLatencyMs = timed > 0 ? totalMs / timed : null;
  const latencyLimitMs =
    calculateTargetLatencyMs(resolved.targetWpm) *
    resolved.reviewPassLatencyMultiplier;

  const passed =
    assessable &&
    rawAccuracy !== null &&
    meanLatencyMs !== null &&
    rawAccuracy >= resolved.reviewPassAccuracy &&
    meanLatencyMs <= latencyLimitMs;

  const outcome = !assessable
    ? 'insufficient_evidence'
    : passed
      ? 'passed'
      : 'failed';

  return {
    key,
    assessable,
    passed,
    outcome,
    attempts,
    latencySamples: timed,
    rawAccuracy,
    meanLatencyMs,
    latencyLimitMs,
  };
}

/**
 * Evaluates all keys captured in a spaced-review session.
 * Deduplicates `reviewKeys` while preserving their captured overdue order.
 *
 * @param {Record<string, Object>} keyStatsByKey Replayed per-key sample map from scoring.
 * @param {Array<string>} [reviewKeys=[]] Captured review keys from session rules.
 * @param {Object} [rules={}] Captured session rules (target WPM, thresholds).
 * @returns {Object} Session-level review assessment summary and per-key results.
 */
export function assessReviewSession(keyStatsByKey = {}, reviewKeys = [], rules = {}) {
  const uniqueKeys = [...new Set(Array.isArray(reviewKeys) ? reviewKeys : [])];
  const results = uniqueKeys.map((key) =>
    assessKeyReview(key, keyStatsByKey?.[key], rules),
  );

  const assessableCount = results.filter((item) => item.assessable).length;
  const passedCount = results.filter((item) => item.passed).length;
  const failedCount = results.filter((item) => item.outcome === 'failed').length;
  const insufficientCount = results.filter(
    (item) => item.outcome === 'insufficient_evidence',
  ).length;

  return {
    results,
    passed: results.length > 0 && results.every((item) => item.passed),
    assessableCount,
    passedCount,
    failedCount,
    insufficientCount,
  };
}

/**
 * Computes the next user-level review schedule for one mastered key after review assessment.
 *
 * Rules (SRS 9.3, SYS-21):
 * - Non-mastered rows are left untouched (`changed: false`).
 * - Insufficient coverage holds `status`, `reviewStage`, `lastReviewAt`, and `nextReviewAt` unchanged.
 * - Failed assessable review returns the key to `in_progress`, resets `reviewStage` to 0,
 *   records `lastReviewAt`, and clears `nextReviewAt` without relocking any group.
 * - Passed assessable review advances `reviewStage` by one step (capped at the final 30-day stage)
 *   and schedules `nextReviewAt = effectiveNow + intervalDays * DAY_MS`.
 *
 * @param {Object|null|undefined} currentKeyStat Current persisted KeyStat row.
 * @param {Object} assessmentResult Single-key result from `assessKeyReview`.
 * @param {Date|number|string} effectiveNow Explicit effective completion timestamp.
 * @param {Object} [config={}] Optional policy overrides (e.g. `reviewIntervalsDays`).
 * @returns {Object} Transition descriptor `{ changed, outcome, intervalDays, next }`.
 */
export function applyReviewOutcome(
  currentKeyStat,
  assessmentResult,
  effectiveNow,
  config = {},
) {
  const effectiveDate = toEffectiveDate(effectiveNow);
  const intervals = resolveIntervals(config);

  if (!currentKeyStat || currentKeyStat.status !== 'mastered') {
    return {
      changed: false,
      outcome: 'not_mastered',
      intervalDays: null,
      next: currentKeyStat ?? null,
    };
  }

  if (!assessmentResult || !assessmentResult.assessable) {
    return {
      changed: false,
      outcome: 'insufficient_evidence',
      intervalDays: null,
      next: {
        status: currentKeyStat.status,
        reviewStage: currentKeyStat.reviewStage ?? 0,
        lastReviewAt: currentKeyStat.lastReviewAt ?? null,
        nextReviewAt: currentKeyStat.nextReviewAt ?? null,
      },
    };
  }

  if (!assessmentResult.passed) {
    return {
      changed: true,
      outcome: 'failed',
      intervalDays: null,
      next: {
        status: 'in_progress',
        reviewStage: 0,
        lastReviewAt: effectiveDate,
        nextReviewAt: null,
      },
    };
  }

  const currentStage = Number.isInteger(currentKeyStat.reviewStage) && currentKeyStat.reviewStage >= 0
    ? currentKeyStat.reviewStage
    : 0;
  const nextStage = Math.min(currentStage + 1, intervals.length - 1);
  const intervalDays = intervals[nextStage];

  return {
    changed: true,
    outcome: 'passed',
    intervalDays,
    next: {
      status: 'mastered',
      reviewStage: nextStage,
      lastReviewAt: effectiveDate,
      nextReviewAt: new Date(effectiveDate.getTime() + intervalDays * DAY_MS),
    },
  };
}

/**
 * Builds deterministic repeated-key review text so every due key receives enough attempts
 * and within-key adjacent latency samples to satisfy the SRS 9.3 review coverage gate.
 *
 * @param {Array<string|Object>} dueKeys Ordered due keys or KeyStat rows.
 * @param {Object} [options={}] Optional formatting options.
 * @param {number} [options.repeats=6] Repetitions per due key (must be >= 6 for 5+ attempts and 3+ timed pairs).
 * @returns {string} Space-separated review passage.
 */
export function buildReviewText(dueKeys = [], { repeats = 6 } = {}) {
  const count = Number.isInteger(repeats) && repeats >= 1 ? repeats : 6;
  return (Array.isArray(dueKeys) ? dueKeys : [])
    .map((item) => (typeof item === 'string' ? item : item?.key))
    .filter((key) => typeof key === 'string' && key.length > 0)
    .map((key) => key.repeat(count))
    .join(' ');
}
