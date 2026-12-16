/**
 * Pure difficulty progression governed by SRS Section 9.2 and SYS-19.
 * Also derives adaptive difficulty tier and passage length from per-key evidence.
 *
 * Rules:
 * - Levels: 1 (key drills/short words), 2 (varied word sequences), 3 (short natural passages).
 * - Below 90% raw accuracy: move down one level (minimum 1).
 * - From 90% to below the raw accuracy gate (95%): hold current level.
 * - At/above raw accuracy gate (95%) AND at/above target net WPM: move up one level (maximum 3).
 * - Otherwise: hold current level.
 * - Difficulty changes are strictly bounded to [1, 3] and feasible levels.
 * - Increasing difficulty NEVER introduces locked characters (Difficulty is separate from unlocking).
 * - No difficulty increase below gate or from sparse/missing evidence.
 */

import {
  DEFAULT_RAW_ACCURACY_GATE,
  DEFAULT_DIFFICULTY_REDUCTION_THRESHOLD,
  DEFAULT_TARGET_WPM,
  DEFAULT_DIFFICULTY_MIN,
  DEFAULT_DIFFICULTY_MAX,
} from './defaults.js';

/**
 * Calculates the next difficulty level based on session performance metrics and explicit rules.
 * Pure function: deterministic and reproducible.
 *
 * @param {Object} params Input parameters.
 * @param {number} [params.currentDifficulty=1] Current difficulty level (1, 2, or 3).
 * @param {Object} params.sessionMetrics Replayed session performance metrics.
 * @param {number|null} params.sessionMetrics.rawAccuracy Raw accuracy percentage (0-100).
 * @param {number|null} params.sessionMetrics.netWpm Net words per minute.
 * @param {Object} [params.rules={}] Configuration rules and gates.
 * @param {number} [params.rules.rawAccuracyGate=95] Minimum raw accuracy to allow difficulty increase.
 * @param {number} [params.rules.difficultyReductionThreshold=90] Threshold below which difficulty drops.
 * @param {number} [params.rules.targetWpm=40] Target net WPM required for difficulty increase.
 * @param {Object} [params.feasibility={}] Content feasibility constraints.
 * @param {number} [params.feasibility.maxFeasibleLevel=3] Maximum difficulty supported by active alphabet.
 * @returns {Object} Progression result with next level, stable reason code, and parameters.
 */
export function calculateNextDifficulty({
  currentDifficulty = DEFAULT_DIFFICULTY_MIN,
  sessionMetrics = {},
  rules = {},
  feasibility = {},
}) {
  const minLevel = DEFAULT_DIFFICULTY_MIN;
  const maxLevel = DEFAULT_DIFFICULTY_MAX;

  // Clamp starting difficulty to valid integer bounds [1, 3]
  const current = Math.min(
    Math.max(Math.floor(currentDifficulty) || minLevel, minLevel),
    maxLevel,
  );

  const rawAccuracyGate = rules.rawAccuracyGate ?? DEFAULT_RAW_ACCURACY_GATE;
  const reductionThreshold =
    rules.difficultyReductionThreshold ?? DEFAULT_DIFFICULTY_REDUCTION_THRESHOLD;
  const targetWpm = rules.targetWpm ?? DEFAULT_TARGET_WPM;
  const maxFeasible = feasibility.maxFeasibleLevel ?? maxLevel;

  const rawAccuracy = sessionMetrics?.rawAccuracy ?? null;
  const netWpm = sessionMetrics?.netWpm ?? null;

  // Handle sparse or missing evidence: hold difficulty; never increase (SYS-19)
  if (rawAccuracy === null || netWpm === null) {
    return {
      previousDifficulty: current,
      difficulty: current,
      changed: false,
      reasonCode: 'DIFFICULTY_HELD_INSUFFICIENT_EVIDENCE',
      reasonParams: {
        rawAccuracy,
        netWpm,
        targetWpm,
        rawAccuracyGate,
        difficultyReductionThreshold: reductionThreshold,
      },
      reason: 'Insufficient performance evidence to adjust difficulty level.',
    };
  }

  // Rule 1: Below 90% raw accuracy -> move down one level (bounded at minLevel)
  if (rawAccuracy < reductionThreshold) {
    const next = Math.max(minLevel, current - 1);
    const changed = next !== current;
    return {
      previousDifficulty: current,
      difficulty: next,
      changed,
      reasonCode: changed ? 'DIFFICULTY_DECREASED' : 'DIFFICULTY_MIN_LEVEL',
      reasonParams: {
        rawAccuracy,
        netWpm,
        targetWpm,
        reductionThreshold,
      },
      reason: changed
        ? `Raw accuracy (${Math.round(rawAccuracy)}%) fell below ${reductionThreshold}% threshold; reducing difficulty level.`
        : `Raw accuracy (${Math.round(rawAccuracy)}%) fell below ${reductionThreshold}%, but already at minimum difficulty.`,
    };
  }

  // Rule 2: From 90% to below the raw accuracy gate (95%) -> hold current level
  if (rawAccuracy < rawAccuracyGate) {
    return {
      previousDifficulty: current,
      difficulty: current,
      changed: false,
      reasonCode: 'DIFFICULTY_HELD_BELOW_GATE',
      reasonParams: {
        rawAccuracy,
        netWpm,
        targetWpm,
        rawAccuracyGate,
      },
      reason: `Raw accuracy (${Math.round(rawAccuracy)}%) is below the ${rawAccuracyGate}% gate; holding difficulty level.`,
    };
  }

  // Rule 3: At or above raw accuracy gate (>= 95%)
  // Check net speed against target WPM
  if (netWpm < targetWpm) {
    return {
      previousDifficulty: current,
      difficulty: current,
      changed: false,
      reasonCode: 'DIFFICULTY_HELD_SPEED',
      reasonParams: {
        rawAccuracy,
        netWpm,
        targetWpm,
        rawAccuracyGate,
      },
      reason: `Raw accuracy met ${rawAccuracyGate}% gate, but net speed (${Math.round(netWpm)} WPM) is below target ${targetWpm} WPM; holding difficulty level.`,
    };
  }

  // Both raw accuracy gate AND target net WPM are met!
  // Check maximum difficulty and content feasibility limits
  if (current >= maxLevel) {
    return {
      previousDifficulty: current,
      difficulty: maxLevel,
      changed: false,
      reasonCode: 'DIFFICULTY_MAX_LEVEL',
      reasonParams: {
        rawAccuracy,
        netWpm,
        targetWpm,
        maxLevel,
      },
      reason: `Met gate and speed target, but already at maximum difficulty level (${maxLevel}).`,
    };
  }

  if (current + 1 > maxFeasible) {
    return {
      previousDifficulty: current,
      difficulty: current,
      changed: false,
      reasonCode: 'DIFFICULTY_FEASIBILITY_LIMIT',
      reasonParams: {
        rawAccuracy,
        netWpm,
        targetWpm,
        maxFeasibleLevel: maxFeasible,
      },
      reason: `Met gate and speed target, but active alphabet restricts difficulty to level ${maxFeasible}.`,
    };
  }

  // Advance one feasible difficulty level
  const next = current + 1;
  return {
    previousDifficulty: current,
    difficulty: next,
    changed: true,
    reasonCode: 'DIFFICULTY_INCREASED',
    reasonParams: {
      rawAccuracy,
      netWpm,
      targetWpm,
      rawAccuracyGate,
    },
    reason: `Met ${rawAccuracyGate}% accuracy gate and ${targetWpm} WPM speed target; increasing difficulty to level ${next}.`,
  };
}

/**
 * Compute adaptive difficulty and target character length from owned KeyStat evidence.
 * @param {object} params
 * @param {Array<{key: string, status?: string, accuracy?: number|null, avgMs?: number|null}>} params.keys
 * @param {number} [params.targetWpm] Student's captured target WPM.
 * @param {string|null} [params.courseLevel] Optional course level ('beginner'|'intermediate'|'advanced').
 * @returns {{
 *   difficulty: 1 | 2 | 3,
 *   targetLength: number,
 *   unlockedCount: number,
 *   masteredCount: number,
 *   meanAccuracy: number | null,
 *   meanWpm: number | null,
 * }}
 */
export function computeAdaptiveProfile({ keys = [], targetWpm = 40, courseLevel = null } = {}) {
  const unlockedCount = keys.length;
  const masteredCount = keys.filter((row) => row.status === 'mastered').length;

  const accuracyRows = keys.filter((row) => typeof row.accuracy === 'number' && Number.isFinite(row.accuracy));
  const meanAccuracy = accuracyRows.length > 0
    ? accuracyRows.reduce((sum, row) => sum + row.accuracy, 0) / accuracyRows.length
    : null;

  const speedRows = keys.filter((row) => typeof row.avgMs === 'number' && Number.isFinite(row.avgMs) && row.avgMs > 0);
  const meanAvgMs = speedRows.length > 0
    ? speedRows.reduce((sum, row) => sum + row.avgMs, 0) / speedRows.length
    : null;
  const meanWpm = meanAvgMs !== null ? 60_000 / (5 * meanAvgMs) : null;
  const speedRatio = meanWpm !== null && targetWpm > 0 ? meanWpm / targetWpm : 0;

  let difficulty = 1;
  let targetLength = unlockedCount <= 10 ? 75 : 85;

  const eligibleForProse = unlockedCount >= 22
    && meanAccuracy !== null
    && meanAccuracy >= 95
    && speedRatio >= 0.75
    && courseLevel !== 'beginner';

  const eligibleForMixed = unlockedCount >= 12
    && meanAccuracy !== null
    && meanAccuracy >= 92
    && (speedRatio >= 0.5 || masteredCount >= 6);

  if (eligibleForProse) {
    difficulty = 3;
    targetLength = Math.min(220, Math.round(140 + Math.min(1, speedRatio - 0.75) * 120));
  } else if (eligibleForMixed) {
    difficulty = 2;
    targetLength = Math.min(140, Math.round(95 + Math.min(1, speedRatio) * 45));
  }

  return {
    difficulty,
    targetLength,
    unlockedCount,
    masteredCount,
    meanAccuracy,
    meanWpm,
  };
}
