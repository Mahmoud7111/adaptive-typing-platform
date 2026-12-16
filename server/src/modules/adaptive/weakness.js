/**
 * Pure weakness calculation from eligible learning evidence.
 * Implements SRS Section 9.1 weakness formula:
 *   weakness = 0.5 * clip((latency - target) / target, 0, 2) + 0.5 * clip(errorRate / 0.03, 0, 3)
 *
 * Missing evidence is treated as unknown, never fabricated as zero or perfect.
 */

import { calculateTargetLatencyMs, DEFAULT_TARGET_WPM } from './defaults.js';

/**
 * Clips a numerical value to the inclusive range [min, max].
 *
 * @param {number} value Number to clamp.
 * @param {number} min Minimum allowed bound.
 * @param {number} max Maximum allowed bound.
 * @returns {number} Clamped value.
 */
export function clip(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Computes the weakness assessment for a single key or letter pair evidence record.
 * Returns null score when evidence is sparse or unknown, preserving SRS exploration priority.
 *
 * @param {Object} evidence Key or pair evidence record.
 * @param {number|null} evidence.accuracy Smoothed accuracy percentage (0-100), or null if missing.
 * @param {number|null} evidence.avgMs Smoothed latency in milliseconds, or null if missing.
 * @param {number} [evidence.attempts=0] Total accuracy attempts recorded.
 * @param {number} [evidence.latencySamples=0] Total eligible latency samples recorded.
 * @param {Object} [options={}] Configuration options.
 * @param {number} [options.targetWpm=40] Target WPM.
 * @param {number} [options.targetLatencyMs] Explicit target latency override in milliseconds.
 * @returns {Object} Weakness evaluation result.
 */
export function calculateWeakness(evidence, options = {}) {
  const attempts = evidence?.attempts ?? 0;
  const latencySamples = evidence?.latencySamples ?? 0;
  const accuracy = evidence?.accuracy ?? null;
  const avgMs = evidence?.avgMs ?? null;

  // Insufficient/unknown evidence must not produce a fabricated weakness score (SRS 9.1).
  const isUnknown =
    attempts === 0 ||
    latencySamples === 0 ||
    accuracy === null ||
    avgMs === null;

  if (isUnknown) {
    return {
      isUnknown: true,
      weakness: null,
      latencyScore: null,
      errorScore: null,
      errorRate: accuracy !== null ? Math.max(0, (100 - accuracy) / 100) : null,
      avgMs,
      targetLatencyMs:
        options.targetLatencyMs ??
        calculateTargetLatencyMs(options.targetWpm ?? DEFAULT_TARGET_WPM),
    };
  }

  const target =
    options.targetLatencyMs ??
    calculateTargetLatencyMs(options.targetWpm ?? DEFAULT_TARGET_WPM);

  // errorRate: fraction between 0.0 and 1.0 (accuracy is 0-100 percentage)
  const errorRate = Math.max(0, (100 - accuracy) / 100);

  // Latency component: clip((latency - target) / target, 0, 2)
  const latencyRatio = (avgMs - target) / target;
  const latencyComponent = clip(latencyRatio, 0, 2);

  // Error component: clip(errorRate / 0.03, 0, 3)
  const errorRatio = errorRate / 0.03;
  const errorComponent = clip(errorRatio, 0, 3);

  // Combined weighted weakness score (0.0 to 2.5)
  const weakness = 0.5 * latencyComponent + 0.5 * errorComponent;

  return {
    isUnknown: false,
    weakness,
    latencyScore: latencyComponent,
    errorScore: errorComponent,
    errorRate,
    avgMs,
    targetLatencyMs: target,
  };
}

/**
 * Separates and ranks keys into known keys (sorted by weakness descending)
 * and unknown keys (sorted by least attempts/samples for exploration priority).
 *
 * @param {Array<Object>} keys Array of key stat objects.
 * @param {Object} [options={}] Configuration options.
 * @returns {{ rankedKnown: Array<Object>, unknownKeys: Array<Object> }}
 */
export function rankKeysByWeakness(keys, options = {}) {
  const known = [];
  const unknown = [];

  for (const item of keys) {
    const analysis = calculateWeakness(item, options);
    const enriched = {
      ...item,
      weaknessAnalysis: analysis,
      weaknessScore: analysis.weakness,
    };

    if (analysis.isUnknown) {
      unknown.push(enriched);
    } else {
      known.push(enriched);
    }
  }

  // Known keys: highest weakness first; tie break on lower accuracy, higher latency, then alphabetical key
  known.sort((a, b) => {
    if (b.weaknessScore !== a.weaknessScore) {
      return b.weaknessScore - a.weaknessScore;
    }
    const accA = a.accuracy ?? 100;
    const accB = b.accuracy ?? 100;
    if (accA !== accB) return accA - accB;
    const latA = a.avgMs ?? 0;
    const latB = b.avgMs ?? 0;
    if (latA !== latB) return latB - latA;
    return a.key.localeCompare(b.key);
  });

  // Unknown keys: least attempts first, then least latency samples, then least sessions, then alphabetical
  unknown.sort((a, b) => {
    const attA = a.attempts ?? 0;
    const attB = b.attempts ?? 0;
    if (attA !== attB) return attA - attB;
    const latA = a.latencySamples ?? 0;
    const latB = b.latencySamples ?? 0;
    if (latA !== latB) return latA - latB;
    const sesA = a.sessions ?? 0;
    const sesB = b.sessions ?? 0;
    if (sesA !== sesB) return sesA - sesB;
    return a.key.localeCompare(b.key);
  });

  return { rankedKnown: known, unknownKeys: unknown };
}
