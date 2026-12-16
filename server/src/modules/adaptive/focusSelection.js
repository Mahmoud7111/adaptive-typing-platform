/**
 * Pure practice focus selection for keys and letter pairs.
 * Implements SRS Section 9.1:
 * - Reserves 1 focus slot for the least-sampled unlocked key when any key lacks mastery evidence.
 * - Reserves 1 slot for the most-overdue review when available.
 * - Fills remaining slots (up to 3–5 keys) by weakness without duplicates.
 * - Selects 2–3 feasible letter pairs from unlocked characters by pair weakness.
 * - Never selects locked keys or introduces locked characters.
 * - Emits stable reason codes and parameter objects for explainability (SYS-22).
 */

import {
  DEFAULT_FOCUS_KEYS_MAX,
  DEFAULT_FOCUS_PAIRS_MAX,
  DEFAULT_MASTERY_ATTEMPTS,
  DEFAULT_MASTERY_LATENCY_SAMPLES,
  DEFAULT_MASTERY_SESSIONS,
  DEFAULT_TARGET_WPM,
  DEFAULT_ENGINE_VERSION,
  calculateTargetLatencyMs,
} from './defaults.js';
import { rankKeysByWeakness, calculateWeakness } from './weakness.js';

/**
 * Evaluates whether a key lacks sufficient evidence to meet mastery standards.
 *
 * @param {Object} keyStat Key statistic record.
 * @param {Object} rules Evidence thresholds.
 * @returns {boolean} True if key lacks full mastery evidence.
 */
function lacksMasteryEvidence(keyStat, rules) {
  if (keyStat.status === 'mastered') return false;
  const minAttempts = rules.masteryAttempts ?? DEFAULT_MASTERY_ATTEMPTS;
  const minLatency = rules.masteryLatencySamples ?? DEFAULT_MASTERY_LATENCY_SAMPLES;
  const minSessions = rules.masterySessions ?? DEFAULT_MASTERY_SESSIONS;

  return (
    (keyStat.attempts ?? 0) < minAttempts ||
    (keyStat.latencySamples ?? 0) < minLatency ||
    (keyStat.sessions ?? 0) < minSessions
  );
}

/**
 * Selects focus keys and letter pairs for an adaptive practice exercise.
 * Pure function: deterministic given input evidence and explicit parameters.
 *
 * @param {Object} params Input parameters.
 * @param {Array<Object>} params.unlockedKeys Unlocked key statistic records (status in_progress or mastered).
 * @param {Array<Object>} [params.pairStats=[]] Letter pair evidence records.
 * @param {Array<string|Object>} [params.overdueReviews=[]] Mastered keys due for review.
 * @param {Object} [params.options={}] Target WPM, slot limits and rules.
 * @returns {Object} Selected focus keys, pairs, and stable explainability reasons.
 */
export function selectFocusItems({
  unlockedKeys = [],
  pairStats = [],
  overdueReviews = [],
  options = {},
}) {
  const engineVersion = options.engineVersion ?? DEFAULT_ENGINE_VERSION;
  const targetWpm = options.targetWpm ?? DEFAULT_TARGET_WPM;
  const targetLatencyMs =
    options.targetLatencyMs ?? calculateTargetLatencyMs(targetWpm);

  const maxKeys = options.focusKeysMax ?? DEFAULT_FOCUS_KEYS_MAX;
  const maxPairs = options.focusPairsMax ?? DEFAULT_FOCUS_PAIRS_MAX;

  // Strict constraint: only unlocked keys are eligible (SYS-18; Difficulty never unlocks characters)
  const eligibleKeys = unlockedKeys.filter((k) => k.status !== 'locked');
  if (!eligibleKeys.length) {
    return {
      focusKeys: [],
      focusPairs: [],
      reasons: [],
      engineVersion,
    };
  }

  const allowedCharSet = new Set(eligibleKeys.map((k) => k.key));
  const maxSlots = Math.min(maxKeys, eligibleKeys.length);
  const selectedKeys = [];
  const selectedKeysSet = new Set();
  const reasons = [];

  const evidenceRules = {
    masteryAttempts: options.masteryAttempts ?? DEFAULT_MASTERY_ATTEMPTS,
    masteryLatencySamples:
      options.masteryLatencySamples ?? DEFAULT_MASTERY_LATENCY_SAMPLES,
    masterySessions: options.masterySessions ?? DEFAULT_MASTERY_SESSIONS,
  };

  // 1. Exploration Slot Reservation (SRS 9.1):
  // "reserves one focus slot for the least-sampled unlocked key when any key lacks mastery evidence"
  const incompleteEvidenceKeys = eligibleKeys.filter((k) =>
    lacksMasteryEvidence(k, evidenceRules),
  );

  if (incompleteEvidenceKeys.length > 0 && selectedKeys.length < maxSlots) {
    // Sort by least attempts, then least latency samples, then least sessions, then alphabetical
    const sortedExploration = [...incompleteEvidenceKeys].sort((a, b) => {
      const attDiff = (a.attempts ?? 0) - (b.attempts ?? 0);
      if (attDiff !== 0) return attDiff;
      const latDiff = (a.latencySamples ?? 0) - (b.latencySamples ?? 0);
      if (latDiff !== 0) return latDiff;
      const sesDiff = (a.sessions ?? 0) - (b.sessions ?? 0);
      if (sesDiff !== 0) return sesDiff;
      return a.key.localeCompare(b.key);
    });

    const explorationKey = sortedExploration[0];
    selectedKeys.push(explorationKey.key);
    selectedKeysSet.add(explorationKey.key);
    reasons.push({
      target: explorationKey.key,
      kind: 'key',
      slot: 'exploration',
      reasonCode: 'EXPLORATION',
      reasonParams: {
        key: explorationKey.key,
        attempts: explorationKey.attempts ?? 0,
        latencySamples: explorationKey.latencySamples ?? 0,
      },
      message: `Exploring unlocked key "${explorationKey.key}" to establish baseline evidence.`,
    });
  }

  // 2. Overdue Review Slot Reservation (SRS 9.1):
  // "reserves one slot for the most-overdue review when available"
  if (overdueReviews.length > 0 && selectedKeys.length < maxSlots) {
    // Normalize overdueReviews: can be strings ['e', 'r'] or objects [{ key: 'e' }]
    const normalizedOverdue = overdueReviews
      .map((item) => (typeof item === 'string' ? item : item?.key))
      .filter((key) => key && allowedCharSet.has(key) && !selectedKeysSet.has(key));

    if (normalizedOverdue.length > 0) {
      const reviewKey = normalizedOverdue[0];
      selectedKeys.push(reviewKey);
      selectedKeysSet.add(reviewKey);
      reasons.push({
        target: reviewKey,
        kind: 'key',
        slot: 'due_review',
        reasonCode: 'DUE_REVIEW',
        reasonParams: { key: reviewKey },
        message: `Reviewing mastered key "${reviewKey}" to reinforce retention.`,
      });
    }
  }

  // 3. Fill Remaining Slots by Weakness without Duplicates (SRS 9.1)
  const remainingCandidates = eligibleKeys.filter(
    (k) => !selectedKeysSet.has(k.key),
  );

  if (remainingCandidates.length > 0 && selectedKeys.length < maxSlots) {
    const { rankedKnown, unknownKeys } = rankKeysByWeakness(remainingCandidates, {
      targetWpm,
      targetLatencyMs,
    });

    // Take from known keys with highest weakness first
    for (const item of rankedKnown) {
      if (selectedKeys.length >= maxSlots) break;
      selectedKeys.push(item.key);
      selectedKeysSet.add(item.key);
      reasons.push({
        target: item.key,
        kind: 'key',
        slot: 'weakness',
        reasonCode: 'WEAK_KEY',
        reasonParams: {
          key: item.key,
          weakness: item.weaknessScore,
          accuracy: item.accuracy !== null ? Math.round(item.accuracy) : null,
          avgMs: item.avgMs !== null ? Math.round(item.avgMs) : null,
        },
        message: `Focusing on weak key "${item.key}".`,
      });
    }

    // If still have slots, take from unknown keys
    for (const item of unknownKeys) {
      if (selectedKeys.length >= maxSlots) break;
      selectedKeys.push(item.key);
      selectedKeysSet.add(item.key);
      reasons.push({
        target: item.key,
        kind: 'key',
        slot: 'weakness',
        reasonCode: 'EXPLORATION',
        reasonParams: {
          key: item.key,
          attempts: item.attempts ?? 0,
        },
        message: `Exploring unlocked key "${item.key}" to establish baseline evidence.`,
      });
    }
  }

  // 4. Letter Pair Selection (SRS 9.1: 2–3 feasible letter pairs)
  // Strict feasibility: both letters must belong to allowedCharSet
  const feasiblePairs = pairStats.filter(
    (p) =>
      typeof p.pair === 'string' &&
      p.pair.length === 2 &&
      allowedCharSet.has(p.pair[0]) &&
      allowedCharSet.has(p.pair[1]),
  );

  // Rank feasible pairs by weakness descending
  const evaluatedPairs = feasiblePairs.map((p) => {
    const analysis = calculateWeakness(p, { targetWpm, targetLatencyMs });
    return {
      ...p,
      weaknessScore: analysis.weakness ?? -1,
      isUnknown: analysis.isUnknown,
    };
  });

  evaluatedPairs.sort((a, b) => {
    if (b.weaknessScore !== a.weaknessScore) {
      return b.weaknessScore - a.weaknessScore;
    }
    const attA = a.attempts ?? 0;
    const attB = b.attempts ?? 0;
    if (attA !== attB) return attA - attB;
    return a.pair.localeCompare(b.pair);
  });

  const selectedPairs = [];
  for (const pairItem of evaluatedPairs) {
    if (selectedPairs.length >= maxPairs) break;
    selectedPairs.push(pairItem.pair);
    reasons.push({
      target: pairItem.pair,
      kind: 'pair',
      slot: 'weakness',
      reasonCode: pairItem.isUnknown ? 'EXPLORATION' : 'WEAK_PAIR',
      reasonParams: {
        pair: pairItem.pair,
        weakness: pairItem.weaknessScore >= 0 ? pairItem.weaknessScore : null,
      },
      message: `Focusing on letter pair "${pairItem.pair}".`,
    });
  }

  // If no recorded pairs exist, construct feasible pairs from selected keys
  if (selectedPairs.length === 0 && selectedKeys.length >= 2) {
    for (let i = 0; i < selectedKeys.length - 1 && selectedPairs.length < maxPairs; i++) {
      const candidatePair = `${selectedKeys[i]}${selectedKeys[i + 1]}`;
      selectedPairs.push(candidatePair);
      reasons.push({
        target: candidatePair,
        kind: 'pair',
        slot: 'heuristic',
        reasonCode: 'EXPLORATION',
        reasonParams: { pair: candidatePair },
        message: `Practicing new letter pair "${candidatePair}".`,
      });
    }
  }

  return {
    focusKeys: selectedKeys,
    focusPairs: selectedPairs,
    reasons,
    engineVersion,
  };
}
