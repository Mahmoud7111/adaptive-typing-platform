/**
 * Pure adaptive defaults and configuration resolver.
 * Reflects SRS Section 9.1 and 9.2 initial engineering parameters.
 * Pure module: does not query database settings or environment variables.
 */

/** EWMA smoothing factor for key and pair statistics. */
export const DEFAULT_ALPHA = 0.2;

/** Raw accuracy gate required to consider difficulty increase or mastery (SYS-19). */
export const DEFAULT_RAW_ACCURACY_GATE = 95;

/** Raw accuracy threshold below which difficulty decreases (SRS 9.2). */
export const DEFAULT_DIFFICULTY_REDUCTION_THRESHOLD = 90;

/** Baseline typing speed target in words per minute. */
export const DEFAULT_TARGET_WPM = 40;

/** Permitted latency multiplier above target latency for mastery or review pass. */
export const DEFAULT_LATENCY_MULTIPLIER = 1.2;

/** Learning latency cutoff in milliseconds; intervals above this are excluded from latency samples. */
export const DEFAULT_LATENCY_CUTOFF_MS = 2000;

/** Minimum smoothed accuracy percentage required for key mastery (error rate <= 3%). */
export const DEFAULT_MASTERY_ACCURACY = 97;

/** Minimum accuracy insert attempts required for key mastery evidence. */
export const DEFAULT_MASTERY_ATTEMPTS = 30;

/** Minimum eligible latency samples required for key mastery evidence. */
export const DEFAULT_MASTERY_LATENCY_SAMPLES = 30;

/** Minimum completed learning sessions contributing evidence for key mastery. */
export const DEFAULT_MASTERY_SESSIONS = 2;

/** Spaced review intervals in days (SRS 9.1). */
export const DEFAULT_REVIEW_INTERVALS_DAYS = Object.freeze([1, 3, 7, 14, 30]);

/** Minimum attempts required for an assessable review session on a key (SRS 9.3). */
export const DEFAULT_REVIEW_MIN_ATTEMPTS = 5;

/** Minimum eligible latency samples required for an assessable review session on a key (SRS 9.3). */
export const DEFAULT_REVIEW_MIN_LATENCY_SAMPLES = 3;

/** Raw accuracy percentage required to pass a review session (SRS 9.3). */
export const DEFAULT_REVIEW_PASS_ACCURACY = 97;

/** Latency multiplier against captured target for passing a review session (SRS 9.3). */
export const DEFAULT_REVIEW_PASS_LATENCY_MULTIPLIER = 1.2;

/** Minimum and maximum focus keys selected per exercise (SRS 9.1: 3–5). */
export const DEFAULT_FOCUS_KEYS_MIN = 3;
export const DEFAULT_FOCUS_KEYS_MAX = 5;

/** Minimum and maximum focus letter pairs selected per exercise (SRS 9.1: 2–3). */
export const DEFAULT_FOCUS_PAIRS_MIN = 2;
export const DEFAULT_FOCUS_PAIRS_MAX = 3;

/** Required minimum occurrences in generated text per selected focus key. */
export const DEFAULT_FOCUS_KEY_COVERAGE = 3;

/** Required minimum occurrences in generated text per selected focus pair. */
export const DEFAULT_FOCUS_PAIR_COVERAGE = 2;

/** Minimum and maximum difficulty levels (SRS 9.2: levels 1, 2, 3). */
export const DEFAULT_DIFFICULTY_MIN = 1;
export const DEFAULT_DIFFICULTY_MAX = 3;

/** Active adaptive engine version identifier (SYS-22). */
export const DEFAULT_ENGINE_VERSION = 'typeflow-adaptive-v1';

/**
 * Calculates the target inter-keystroke latency in milliseconds for a given target WPM.
 * Formula: 60,000 ms / (5 characters per word * targetWpm)
 *
 * @param {number} [targetWpm=DEFAULT_TARGET_WPM] Target speed in words per minute.
 * @returns {number} Target latency in milliseconds.
 */
export function calculateTargetLatencyMs(targetWpm = DEFAULT_TARGET_WPM) {
  const safeWpm = Number.isFinite(targetWpm) && targetWpm > 0 ? targetWpm : DEFAULT_TARGET_WPM;
  return 60000 / (5 * safeWpm);
}

/**
 * Resolves full adaptive configuration by merging caller overrides onto defaults.
 *
 * @param {Object} [overrides={}] Custom settings to override defaults.
 * @returns {Readonly<Object>} Complete frozen adaptive configuration object.
 */
export function resolveAdaptiveConfig(overrides = {}) {
  const targetWpm = overrides.targetWpm ?? DEFAULT_TARGET_WPM;
  const targetLatencyMs = overrides.targetLatencyMs ?? calculateTargetLatencyMs(targetWpm);

  return Object.freeze({
    alpha: overrides.alpha ?? DEFAULT_ALPHA,
    rawAccuracyGate: overrides.rawAccuracyGate ?? DEFAULT_RAW_ACCURACY_GATE,
    difficultyReductionThreshold:
      overrides.difficultyReductionThreshold ?? DEFAULT_DIFFICULTY_REDUCTION_THRESHOLD,
    targetWpm,
    targetLatencyMs,
    latencyMultiplier: overrides.latencyMultiplier ?? DEFAULT_LATENCY_MULTIPLIER,
    latencyCutoffMs: overrides.latencyCutoffMs ?? DEFAULT_LATENCY_CUTOFF_MS,
    masteryAccuracy: overrides.masteryAccuracy ?? DEFAULT_MASTERY_ACCURACY,
    masteryAttempts: overrides.masteryAttempts ?? DEFAULT_MASTERY_ATTEMPTS,
    masteryLatencySamples:
      overrides.masteryLatencySamples ?? DEFAULT_MASTERY_LATENCY_SAMPLES,
    masterySessions: overrides.masterySessions ?? DEFAULT_MASTERY_SESSIONS,
    reviewIntervalsDays: Object.freeze(
      overrides.reviewIntervalsDays ?? [...DEFAULT_REVIEW_INTERVALS_DAYS],
    ),
    reviewMinAttempts: overrides.reviewMinAttempts ?? DEFAULT_REVIEW_MIN_ATTEMPTS,
    reviewMinLatencySamples:
      overrides.reviewMinLatencySamples ?? DEFAULT_REVIEW_MIN_LATENCY_SAMPLES,
    reviewPassAccuracy:
      overrides.reviewPassAccuracy ?? DEFAULT_REVIEW_PASS_ACCURACY,
    reviewPassLatencyMultiplier:
      overrides.reviewPassLatencyMultiplier ?? DEFAULT_REVIEW_PASS_LATENCY_MULTIPLIER,
    focusKeysMin: overrides.focusKeysMin ?? DEFAULT_FOCUS_KEYS_MIN,
    focusKeysMax: overrides.focusKeysMax ?? DEFAULT_FOCUS_KEYS_MAX,
    focusPairsMin: overrides.focusPairsMin ?? DEFAULT_FOCUS_PAIRS_MIN,
    focusPairsMax: overrides.focusPairsMax ?? DEFAULT_FOCUS_PAIRS_MAX,
    focusKeyCoverage: overrides.focusKeyCoverage ?? DEFAULT_FOCUS_KEY_COVERAGE,
    focusPairCoverage: overrides.focusPairCoverage ?? DEFAULT_FOCUS_PAIR_COVERAGE,
    difficultyMin: overrides.difficultyMin ?? DEFAULT_DIFFICULTY_MIN,
    difficultyMax: overrides.difficultyMax ?? DEFAULT_DIFFICULTY_MAX,
    engineVersion: overrides.engineVersion ?? DEFAULT_ENGINE_VERSION,
  });
}
