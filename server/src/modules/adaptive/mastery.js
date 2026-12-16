/**
 * Pure mastery evaluation and prerequisite unlocking.
 * Implements SRS Section 9.1 and SYS-20:
 * - Mark mastery only when all evidence thresholds are met (attempts, latency samples, sessions, accuracy, latency).
 * - Sparse evidence never implies mastery.
 * - Unlock groups when their prerequisites are satisfied.
 * - Preserve earned unlocks and teammate regression cases.
 */

import {
  DEFAULT_MASTERY_ACCURACY,
  DEFAULT_MASTERY_ATTEMPTS,
  DEFAULT_MASTERY_LATENCY_SAMPLES,
  DEFAULT_MASTERY_SESSIONS,
  DEFAULT_LATENCY_MULTIPLIER,
  DEFAULT_TARGET_WPM,
  calculateTargetLatencyMs,
} from './defaults.js';
import { updateKeyEvidence as updateBaseEvidence } from './statsUpdate.js';

/**
 * Evaluates whether a key's accumulated evidence and performance meet mastery standards (SYS-20).
 *
 * Requirements:
 * - At least 30 accuracy attempts (masteryAttempts).
 * - At least 30 eligible latency samples (masteryLatencySamples).
 * - At least 2 completed learning sessions (masterySessions).
 * - Smoothed accuracy >= 97% (masteryAccuracy; error rate <= 3%).
 * - Smoothed latency <= 1.2 * target latency (targetLatency = 60000 / (5 * targetWpm)).
 * - Session raw accuracy must have passed the gate (rules.passed !== false).
 * - Sparse evidence never awards mastery.
 *
 * @param {Object} stat Key statistic record.
 * @param {Object} [rules={}] Mastery rules and thresholds.
 * @returns {boolean} True if key meets all mastery criteria.
 */
export function checkKeyMastery(stat, rules = {}) {
  if (!stat || stat.status === 'locked') {
    return false;
  }

  const minAttempts = rules.masteryAttempts ?? DEFAULT_MASTERY_ATTEMPTS;
  const minLatency = rules.masteryLatencySamples ?? DEFAULT_MASTERY_LATENCY_SAMPLES;
  const minSessions = rules.masterySessions ?? DEFAULT_MASTERY_SESSIONS;
  const minAccuracy = rules.masteryAccuracy ?? DEFAULT_MASTERY_ACCURACY;
  const targetWpm = rules.targetWpm ?? DEFAULT_TARGET_WPM;
  const latencyMultiplier = rules.latencyMultiplier ?? DEFAULT_LATENCY_MULTIPLIER;
  const targetLatency = calculateTargetLatencyMs(targetWpm);
  const maxAllowedLatency = latencyMultiplier * targetLatency;

  const hasEvidence =
    (stat.attempts ?? 0) >= minAttempts &&
    (stat.latencySamples ?? 0) >= minLatency &&
    (stat.sessions ?? 0) >= minSessions;

  if (!hasEvidence) {
    return false;
  }

  if (stat.accuracy === null || stat.accuracy === undefined) {
    return false;
  }
  if (stat.avgMs === null || stat.avgMs === undefined) {
    return false;
  }

  const meetsPerformance =
    stat.accuracy >= minAccuracy && stat.avgMs <= maxAllowedLatency;

  const passedGate = rules.passed !== false;

  return meetsPerformance && passedGate;
}

/**
 * Updates a key's learning evidence and promotes in_progress to mastered if all criteria are met.
 *
 * @param {Object} row Current key statistic record.
 * @param {Object} sample Session sample data for this key.
 * @param {Object} [rules={}] Session rules, target WPM, and accuracy gate outcome.
 * @returns {Object} Updated key statistic record.
 */
export function updateKeyEvidence(row, sample, rules = {}) {
  const next = updateBaseEvidence(row, sample, rules);

  if (row.status === 'in_progress' && checkKeyMastery(next, rules)) {
    next.status = 'mastered';
  }

  return next;
}

/**
 * Identifies keys belonging to successor groups whose prerequisites are fully mastered.
 * Preserves teammate prerequisite unlocking logic.
 *
 * @param {Array<Object>} groups All active curriculum key groups.
 * @param {Array<Object>} stats Current key statistics for the student.
 * @returns {Array<string>} Character keys eligible for unlocking.
 */
export function eligibleUnlocks(groups, stats) {
  const mastered = new Set(
    stats.filter((row) => row.status === 'mastered').map((row) => row.key),
  );

  return groups
    .filter((group) => {
      // Single prerequisite reference (current schema)
      if (group.prerequisiteId !== null && group.prerequisiteId !== undefined) {
        const prerequisite = groups.find((item) => item.id === group.prerequisiteId);
        return (
          prerequisite && [...prerequisite.keys].every((key) => mastered.has(key))
        );
      }

      // Array prerequisiteGroupIds reference (compatible evolution)
      if (
        Array.isArray(group.prerequisiteGroupIds) &&
        group.prerequisiteGroupIds.length > 0
      ) {
        return group.prerequisiteGroupIds.every((prereqId) => {
          const prerequisite = groups.find((item) => item.id === prereqId);
          return (
            prerequisite &&
            [...prerequisite.keys].every((key) => mastered.has(key))
          );
        });
      }

      return false;
    })
    .flatMap((group) => [...group.keys]);
}
