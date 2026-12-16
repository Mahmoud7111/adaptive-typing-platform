/**
 * Unit tests for TypeFlow adaptive learning engine, statistics updates,
 * weakness analysis, focus selection, difficulty progression, and recommendations.
 * Verifies SYS-17–20, 22–23 and SRS Section 9.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_ALPHA,
  DEFAULT_RAW_ACCURACY_GATE,
  DEFAULT_DIFFICULTY_REDUCTION_THRESHOLD,
  DEFAULT_TARGET_WPM,
  DEFAULT_LATENCY_MULTIPLIER,
  DEFAULT_MASTERY_ACCURACY,
  DEFAULT_MASTERY_ATTEMPTS,
  DEFAULT_MASTERY_LATENCY_SAMPLES,
  DEFAULT_MASTERY_SESSIONS,
  DEFAULT_REVIEW_INTERVALS_DAYS,
  calculateTargetLatencyMs,
  resolveAdaptiveConfig,
} from '../../src/modules/adaptive/defaults.js';

import {
  calculateWeakness,
  rankKeysByWeakness,
} from '../../src/modules/adaptive/weakness.js';

import {
  updateKeyEvidence as updateBaseEvidence,
  updatePairEvidence,
  extractPairEvidence,
} from '../../src/modules/adaptive/statsUpdate.js';

import {
  checkKeyMastery,
  updateKeyEvidence,
  eligibleUnlocks,
} from '../../src/modules/adaptive/mastery.js';

import {
  calculateNextDifficulty,
} from '../../src/modules/adaptive/difficulty.js';

import {
  selectFocusItems,
} from '../../src/modules/adaptive/focusSelection.js';

import {
  recommendNext,
} from '../../src/modules/path/recommend.js';

import {
  keyStatSchema,
  pairStatSchema,
  adaptiveReasonCodeSchema,
  adaptiveEventSchema,
  difficultyLevelSchema,
  recommendationSchema,
} from '@typeflow/shared';

// ---------------------------------------------------------------------------
// 1. SRS Defaults and Initial Parameters (SRS 9.1 & 9.2)
// ---------------------------------------------------------------------------

test('adaptive defaults match SRS Section 9.1 parameters', () => {
  assert.equal(DEFAULT_ALPHA, 0.2);
  assert.equal(DEFAULT_RAW_ACCURACY_GATE, 95);
  assert.equal(DEFAULT_DIFFICULTY_REDUCTION_THRESHOLD, 90);
  assert.equal(DEFAULT_TARGET_WPM, 40);
  assert.equal(DEFAULT_LATENCY_MULTIPLIER, 1.2);
  assert.equal(DEFAULT_MASTERY_ACCURACY, 97);
  assert.equal(DEFAULT_MASTERY_ATTEMPTS, 30);
  assert.equal(DEFAULT_MASTERY_LATENCY_SAMPLES, 30);
  assert.equal(DEFAULT_MASTERY_SESSIONS, 2);
  assert.deepEqual(DEFAULT_REVIEW_INTERVALS_DAYS, [1, 3, 7, 14, 30]);

  // Target latency formula: 60000 / (5 * targetWpm)
  // At 40 WPM: 60000 / (5 * 40) = 300 ms
  assert.equal(calculateTargetLatencyMs(40), 300);
  // At 60 WPM: 60000 / (5 * 60) = 200 ms
  assert.equal(calculateTargetLatencyMs(60), 200);

  const config = resolveAdaptiveConfig({ targetWpm: 50 });
  assert.equal(config.targetWpm, 50);
  assert.equal(config.targetLatencyMs, 240);
  assert.equal(config.rawAccuracyGate, 95);
});

// ---------------------------------------------------------------------------
// 2. Pure Weakness Formula and Unknown Handling (SRS 9.1)
// ---------------------------------------------------------------------------

test('weakness formula computes exact SRS weighted scores', () => {
  // Target = 300 ms (40 WPM)
  // Perfect key: accuracy 100% (errorRate 0), latency 250 ms (<= 300 ms)
  // latencyRatio <= 0 -> clip(..., 0, 2) = 0
  // errorRatio = 0 -> clip(..., 0, 3) = 0
  // weakness = 0.5 * 0 + 0.5 * 0 = 0.0
  const perfect = calculateWeakness(
    { accuracy: 100, avgMs: 250, attempts: 50, latencySamples: 50 },
    { targetWpm: 40 },
  );
  assert.equal(perfect.isUnknown, false);
  assert.equal(perfect.weakness, 0);

  // Key with 97% accuracy (errorRate 0.03) and latency 600 ms (2 * target)
  // latencyRatio = (600 - 300) / 300 = 1.0 -> clip(1.0, 0, 2) = 1.0
  // errorRatio = 0.03 / 0.03 = 1.0 -> clip(1.0, 0, 3) = 1.0
  // weakness = 0.5 * 1.0 + 0.5 * 1.0 = 1.0
  const moderate = calculateWeakness(
    { accuracy: 97, avgMs: 600, attempts: 50, latencySamples: 50 },
    { targetWpm: 40 },
  );
  assert.equal(moderate.isUnknown, false);
  assert.equal(moderate.weakness, 1.0);
  assert.equal(moderate.latencyScore, 1.0);
  assert.equal(moderate.errorScore, 1.0);

  // Severe weakness clipping boundary:
  // Latency = 1200 ms (4 * target) -> clipped to 2.0 (0.5 * 2 = 1.0)
  // ErrorRate = 0.15 (15% errors, 85% accuracy) -> 0.15 / 0.03 = 5.0 -> clipped to 3.0 (0.5 * 3 = 1.5)
  // Total weakness = 1.0 + 1.5 = 2.5 (maximum theoretical weakness)
  const severe = calculateWeakness(
    { accuracy: 85, avgMs: 1200, attempts: 50, latencySamples: 50 },
    { targetWpm: 40 },
  );
  assert.equal(severe.isUnknown, false);
  assert.equal(severe.weakness, 2.5);
  assert.equal(severe.latencyScore, 2.0);
  assert.equal(severe.errorScore, 3.0);
});

test('weakness handles unknown/sparse evidence explicitly without fabricated scores', () => {
  // Missing latency or accuracy must be unknown, not 0
  const missingLatency = calculateWeakness(
    { accuracy: 98, avgMs: null, attempts: 5, latencySamples: 0 },
    { targetWpm: 40 },
  );
  assert.equal(missingLatency.isUnknown, true);
  assert.equal(missingLatency.weakness, null);

  const zeroAttempts = calculateWeakness(
    { accuracy: null, avgMs: null, attempts: 0, latencySamples: 0 },
    { targetWpm: 40 },
  );
  assert.equal(zeroAttempts.isUnknown, true);
  assert.equal(zeroAttempts.weakness, null);

  // rankKeysByWeakness correctly separates known vs unknown keys
  const keys = [
    { key: 'f', accuracy: 100, avgMs: 200, attempts: 40, latencySamples: 40 },
    { key: 'd', accuracy: 91, avgMs: 400, attempts: 40, latencySamples: 40 },
    { key: 'k', accuracy: null, avgMs: null, attempts: 0, latencySamples: 0 },
    { key: 'j', accuracy: 98, avgMs: null, attempts: 4, latencySamples: 0 },
  ];

  const { rankedKnown, unknownKeys } = rankKeysByWeakness(keys, { targetWpm: 40 });
  assert.equal(rankedKnown.length, 2);
  assert.equal(unknownKeys.length, 2);
  // 'd' has higher weakness than 'f'
  assert.equal(rankedKnown[0].key, 'd');
  assert.equal(rankedKnown[1].key, 'f');
  // 'k' has fewer attempts (0) than 'j' (4)
  assert.equal(unknownKeys[0].key, 'k');
  assert.equal(unknownKeys[1].key, 'j');
});

// ---------------------------------------------------------------------------
// 3. Learning Statistics Updates (SYS-17, SRS 9.1)
// ---------------------------------------------------------------------------

test('statsUpdate applies EWMA smoothing and keeps accuracy/latency separate', () => {
  const initial = {
    key: 'a',
    status: 'in_progress',
    accuracy: 90,
    avgMs: 300,
    attempts: 10,
    latencySamples: 10,
    sessions: 1,
  };

  // Session: 10 attempts, 0 errors (100% accuracy), 5 timed samples with avg 200 ms
  // alpha = 0.2
  // expected accuracy: 90 * 0.8 + 100 * 0.2 = 72 + 20 = 92
  // expected latency: 300 * 0.8 + 200 * 0.2 = 240 + 40 = 280
  const sample = { attempts: 10, errors: 0, timed: 5, totalMs: 1000 };
  const updated = updateBaseEvidence(initial, sample, { alpha: 0.2 });

  assert.equal(updated.attempts, 20);
  assert.equal(updated.latencySamples, 15);
  assert.equal(updated.sessions, 2);
  assert.equal(Math.round(updated.accuracy), 92);
  assert.equal(Math.round(updated.avgMs), 280);

  // When a session has 0 latency samples (e.g. only errors or pauses),
  // avgMs is preserved and NOT set to 0 or null
  const noLatencySample = { attempts: 5, errors: 5, timed: 0, totalMs: 0 };
  const updated2 = updateBaseEvidence(updated, noLatencySample, { alpha: 0.2 });
  assert.equal(updated2.attempts, 25);
  assert.equal(updated2.latencySamples, 15);
  assert.equal(updated2.sessions, 3);
  assert.equal(updated2.avgMs, updated.avgMs);

  // Verify updatePairEvidence behaves consistently for letter pairs
  const initialPair = { pair: 'th', accuracy: null, avgMs: null, attempts: 0, latencySamples: 0, sessions: 0 };
  const updatedPair = updatePairEvidence(
    initialPair,
    { attempts: 10, errors: 1, timed: 5, totalMs: 900 },
    { alpha: 0.2 },
  );
  assert.equal(updatedPair.attempts, 10);
  assert.equal(updatedPair.latencySamples, 5);
  assert.equal(updatedPair.sessions, 1);
  assert.equal(Math.round(updatedPair.accuracy), 90);
  assert.equal(Math.round(updatedPair.avgMs), 180);
});

test('extractPairEvidence extracts adjacent printable pairs and excludes pauses/spaces', () => {
  const text = 'ab cd';
  const events = [
    { seq: 0, type: 'insert', char: 'a', t: 0 },
    { seq: 1, type: 'insert', char: 'b', t: 150 }, // 'ab' pair
    { seq: 2, type: 'insert', char: ' ', t: 300 }, // space breaks pair
    { seq: 3, type: 'insert', char: 'c', t: 500 },
    { seq: 4, type: 'insert', char: 'x', t: 650 }, // mistake on 'd'
  ];

  const pairs = extractPairEvidence(text, events, { latencyCutoffMs: 2000 });
  assert.equal(pairs['ab'].attempts, 1);
  assert.equal(pairs['ab'].errors, 0);
  assert.equal(pairs['ab'].timed, 1);
  assert.equal(pairs['ab'].totalMs, 150);

  // 'cd' had an attempt on 'd' that was an error
  assert.equal(pairs['cd'].attempts, 1);
  assert.equal(pairs['cd'].errors, 1);
  assert.equal(pairs['cd'].timed, 0);

  // Spaces do not create letter pairs
  assert.equal(pairs['b '], undefined);
  assert.equal(pairs[' c'], undefined);
});

// ---------------------------------------------------------------------------
// 4. Difficulty Progression and Feasible Bounds (SYS-19, SRS 9.2)
// ---------------------------------------------------------------------------

test('difficulty progression decreases below 90% and holds between 90% and gate', () => {
  // Below 90% raw accuracy -> decreases level by 1
  const down = calculateNextDifficulty({
    currentDifficulty: 2,
    sessionMetrics: { rawAccuracy: 88, netWpm: 45 },
    rules: { rawAccuracyGate: 95, difficultyReductionThreshold: 90, targetWpm: 40 },
  });
  assert.equal(down.difficulty, 1);
  assert.equal(down.changed, true);
  assert.equal(down.reasonCode, 'DIFFICULTY_DECREASED');

  // Below 90% at level 1 -> bounded at level 1
  const floor = calculateNextDifficulty({
    currentDifficulty: 1,
    sessionMetrics: { rawAccuracy: 85, netWpm: 30 },
  });
  assert.equal(floor.difficulty, 1);
  assert.equal(floor.changed, false);
  assert.equal(floor.reasonCode, 'DIFFICULTY_MIN_LEVEL');

  // From 90% to < 95% -> holds difficulty
  const holdBelowGate = calculateNextDifficulty({
    currentDifficulty: 2,
    sessionMetrics: { rawAccuracy: 93, netWpm: 50 },
    rules: { rawAccuracyGate: 95, difficultyReductionThreshold: 90, targetWpm: 40 },
  });
  assert.equal(holdBelowGate.difficulty, 2);
  assert.equal(holdBelowGate.changed, false);
  assert.equal(holdBelowGate.reasonCode, 'DIFFICULTY_HELD_BELOW_GATE');
});

test('difficulty increases only at/above gate AND at/above target net WPM', () => {
  // Accuracy >= 95% gate BUT net WPM < target WPM -> hold level
  const holdSpeed = calculateNextDifficulty({
    currentDifficulty: 1,
    sessionMetrics: { rawAccuracy: 98, netWpm: 35 },
    rules: { rawAccuracyGate: 95, targetWpm: 40 },
  });
  assert.equal(holdSpeed.difficulty, 1);
  assert.equal(holdSpeed.changed, false);
  assert.equal(holdSpeed.reasonCode, 'DIFFICULTY_HELD_SPEED');

  // Accuracy >= 95% gate AND net WPM >= target WPM -> increase level
  const increase = calculateNextDifficulty({
    currentDifficulty: 1,
    sessionMetrics: { rawAccuracy: 96, netWpm: 42 },
    rules: { rawAccuracyGate: 95, targetWpm: 40 },
  });
  assert.equal(increase.difficulty, 2);
  assert.equal(increase.changed, true);
  assert.equal(increase.reasonCode, 'DIFFICULTY_INCREASED');

  // At max level 3 -> bounded at 3
  const max = calculateNextDifficulty({
    currentDifficulty: 3,
    sessionMetrics: { rawAccuracy: 99, netWpm: 60 },
    rules: { rawAccuracyGate: 95, targetWpm: 40 },
  });
  assert.equal(max.difficulty, 3);
  assert.equal(max.changed, false);
  assert.equal(max.reasonCode, 'DIFFICULTY_MAX_LEVEL');

  // Content feasibility limit prevents increase
  const restricted = calculateNextDifficulty({
    currentDifficulty: 2,
    sessionMetrics: { rawAccuracy: 98, netWpm: 50 },
    rules: { rawAccuracyGate: 95, targetWpm: 40 },
    feasibility: { maxFeasibleLevel: 2 },
  });
  assert.equal(restricted.difficulty, 2);
  assert.equal(restricted.changed, false);
  assert.equal(restricted.reasonCode, 'DIFFICULTY_FEASIBILITY_LIMIT');
});

test('difficulty never increases below gate or from sparse/missing evidence', () => {
  const missing = calculateNextDifficulty({
    currentDifficulty: 1,
    sessionMetrics: { rawAccuracy: null, netWpm: null },
  });
  assert.equal(missing.difficulty, 1);
  assert.equal(missing.changed, false);
  assert.equal(missing.reasonCode, 'DIFFICULTY_HELD_INSUFFICIENT_EVIDENCE');
});

// ---------------------------------------------------------------------------
// 5. Mastery and Prerequisite Unlocking (SYS-20, SRS 9.1 & 9.2)
// ---------------------------------------------------------------------------

test('mastery requires all evidence thresholds and performance criteria', () => {
  const rules = {
    masteryAttempts: 30,
    masteryLatencySamples: 30,
    masterySessions: 2,
    masteryAccuracy: 97,
    targetWpm: 40,
    latencyMultiplier: 1.2,
    passed: true,
  };

  // Sparse attempts (< 30) -> no mastery
  assert.equal(
    checkKeyMastery(
      { status: 'in_progress', attempts: 29, latencySamples: 30, sessions: 2, accuracy: 98, avgMs: 250 },
      rules,
    ),
    false,
  );

  // Sparse latency samples (< 30) -> no mastery
  assert.equal(
    checkKeyMastery(
      { status: 'in_progress', attempts: 50, latencySamples: 25, sessions: 2, accuracy: 98, avgMs: 250 },
      rules,
    ),
    false,
  );

  // Sparse sessions (< 2) -> no mastery
  assert.equal(
    checkKeyMastery(
      { status: 'in_progress', attempts: 50, latencySamples: 50, sessions: 1, accuracy: 98, avgMs: 250 },
      rules,
    ),
    false,
  );

  // Low accuracy (< 97%) -> no mastery
  assert.equal(
    checkKeyMastery(
      { status: 'in_progress', attempts: 50, latencySamples: 50, sessions: 2, accuracy: 96, avgMs: 250 },
      rules,
    ),
    false,
  );

  // High latency (> 360 ms) -> no mastery
  assert.equal(
    checkKeyMastery(
      { status: 'in_progress', attempts: 50, latencySamples: 50, sessions: 2, accuracy: 98, avgMs: 370 },
      rules,
    ),
    false,
  );

  // Failed session raw accuracy gate (passed = false) -> no mastery
  assert.equal(
    checkKeyMastery(
      { status: 'in_progress', attempts: 50, latencySamples: 50, sessions: 2, accuracy: 98, avgMs: 250 },
      { ...rules, passed: false },
    ),
    false,
  );

  // Meets all criteria -> mastery achieved!
  assert.equal(
    checkKeyMastery(
      { status: 'in_progress', attempts: 30, latencySamples: 30, sessions: 2, accuracy: 97, avgMs: 360 },
      rules,
    ),
    true,
  );
});

test('prerequisite unlocking unlocks next group only when all prerequisite keys are mastered', () => {
  const groups = [
    { id: 1, name: 'Home row', keys: 'fj', prerequisiteId: null },
    { id: 2, name: 'Top row', keys: 'ru', prerequisiteId: 1 },
  ];

  // Only 'f' mastered -> 'ru' stays locked
  const partialStats = [
    { key: 'f', status: 'mastered' },
    { key: 'j', status: 'in_progress' },
    { key: 'r', status: 'locked' },
    { key: 'u', status: 'locked' },
  ];
  assert.deepEqual(eligibleUnlocks(groups, partialStats), []);

  // Both 'f' and 'j' mastered -> 'ru' is unlocked!
  const fullStats = [
    { key: 'f', status: 'mastered' },
    { key: 'j', status: 'mastered' },
    { key: 'r', status: 'locked' },
    { key: 'u', status: 'locked' },
  ];
  assert.deepEqual(eligibleUnlocks(groups, fullStats), ['r', 'u']);
});

// ---------------------------------------------------------------------------
// 6. Focus Selection Policy (SYS-18, SRS 9.1)
// ---------------------------------------------------------------------------

test('focus selection reserves exploration and due review slots and fills with weak keys', () => {
  const unlockedKeys = [
    // Exploration candidate: least attempts among incomplete evidence
    { key: 'e', status: 'in_progress', attempts: 2, latencySamples: 0, sessions: 1, accuracy: 100, avgMs: null },
    // Mastered key
    { key: 'f', status: 'mastered', attempts: 60, latencySamples: 60, sessions: 3, accuracy: 99, avgMs: 200 },
    // High weakness key (error rate 10%, latency 500 ms)
    { key: 'd', status: 'in_progress', attempts: 40, latencySamples: 40, sessions: 2, accuracy: 90, avgMs: 500 },
    // Low weakness key (error rate 2%, latency 250 ms)
    { key: 's', status: 'in_progress', attempts: 40, latencySamples: 40, sessions: 2, accuracy: 98, avgMs: 250 },
  ];

  const overdueReviews = ['f'];
  const pairStats = [
    { pair: 'de', attempts: 20, latencySamples: 20, accuracy: 88, avgMs: 450 },
    { pair: 'fs', attempts: 20, latencySamples: 20, accuracy: 98, avgMs: 220 },
  ];

  const focus = selectFocusItems({
    unlockedKeys,
    pairStats,
    overdueReviews,
    options: { targetWpm: 40, focusKeysMax: 3, focusPairsMax: 2 },
  });

  // Slot 1: 'e' (exploration: least attempts among incomplete evidence)
  // Slot 2: 'f' (overdue review)
  // Slot 3: 'd' (highest weakness)
  assert.equal(focus.focusKeys.length, 3);
  assert.equal(focus.focusKeys[0], 'e');
  assert.equal(focus.focusKeys[1], 'f');
  assert.equal(focus.focusKeys[2], 'd');

  // Verify explainability reasons
  assert.equal(focus.reasons.some((r) => r.target === 'e' && r.reasonCode === 'EXPLORATION'), true);
  assert.equal(focus.reasons.some((r) => r.target === 'f' && r.reasonCode === 'DUE_REVIEW'), true);
  assert.equal(focus.reasons.some((r) => r.target === 'd' && r.reasonCode === 'WEAK_KEY'), true);

  // Pair selection selects feasible pairs ('de' is weak)
  assert.equal(focus.focusPairs.includes('de'), true);
});

test('focus selection never selects locked keys or characters', () => {
  const mixedKeys = [
    { key: 'f', status: 'in_progress', attempts: 10, latencySamples: 10, sessions: 1, accuracy: 95, avgMs: 300 },
    { key: 'x', status: 'locked', attempts: 0, latencySamples: 0, sessions: 0, accuracy: null, avgMs: null },
  ];

  const pairStats = [
    // Contains locked 'x'
    { pair: 'fx', attempts: 10, latencySamples: 10, accuracy: 70, avgMs: 600 },
  ];

  const focus = selectFocusItems({
    unlockedKeys: mixedKeys,
    pairStats,
    options: { targetWpm: 40 },
  });

  // 'x' must never be selected
  assert.equal(focus.focusKeys.includes('x'), false);
  // 'fx' must never be selected because 'x' is locked
  assert.equal(focus.focusPairs.includes('fx'), false);
});

// ---------------------------------------------------------------------------
// 7. Deterministic Behavioral Profiles (Done When criteria)
// ---------------------------------------------------------------------------

test('profile 1: Novice profile behaves deterministically with exploration and no premature mastery', () => {
  // Novice has few attempts, sparse evidence, and unmastered keys
  const noviceKeys = [
    { key: 'f', status: 'in_progress', attempts: 6, latencySamples: 4, sessions: 1, accuracy: 94, avgMs: 350 },
    { key: 'j', status: 'in_progress', attempts: 4, latencySamples: 2, sessions: 1, accuracy: 88, avgMs: 420 },
  ];

  // Check mastery is NOT awarded from sparse evidence
  for (const key of noviceKeys) {
    assert.equal(checkKeyMastery(key, { targetWpm: 40 }), false);
  }

  // Focus selection prioritizes the least-sampled key ('j' with 4 attempts) for exploration
  const focus = selectFocusItems({ unlockedKeys: noviceKeys, options: { targetWpm: 40 } });
  assert.equal(focus.focusKeys[0], 'j');
  assert.equal(focus.reasons[0].reasonCode, 'EXPLORATION');

  // Difficulty progression: if novice session raw accuracy is 85% (< 90%), difficulty stays at level 1
  const diffResult = calculateNextDifficulty({
    currentDifficulty: 1,
    sessionMetrics: { rawAccuracy: 85, netWpm: 15 },
    rules: { targetWpm: 40 },
  });
  assert.equal(diffResult.difficulty, 1);
  assert.equal(diffResult.changed, false);
});

test('profile 2: Fast-inaccurate profile decreases difficulty and flags error weakness', () => {
  // Fast typist: latency 180 ms (target 300 ms), but raw accuracy 87% (< 90%)
  const diff = calculateNextDifficulty({
    currentDifficulty: 2,
    sessionMetrics: { rawAccuracy: 87, netWpm: 60 },
    rules: { targetWpm: 40, rawAccuracyGate: 95, difficultyReductionThreshold: 90 },
  });
  assert.equal(diff.difficulty, 1);
  assert.equal(diff.changed, true);
  assert.equal(diff.reasonCode, 'DIFFICULTY_DECREASED');

  // Key evidence has high error rate
  const fastInaccurateKey = {
    key: 'k',
    status: 'in_progress',
    attempts: 40,
    latencySamples: 35,
    sessions: 2,
    accuracy: 88, // 12% error rate
    avgMs: 190,
  };

  // Mastery must NOT be awarded (accuracy 88% < 97%)
  assert.equal(checkKeyMastery(fastInaccurateKey, { targetWpm: 40 }), false);

  // Weakness analysis flags high error score
  const weak = calculateWeakness(fastInaccurateKey, { targetWpm: 40 });
  assert.equal(weak.isUnknown, false);
  // errorRate = 0.12, 0.12 / 0.03 = 4.0 clipped to 3.0 -> errorScore = 3.0
  assert.equal(weak.errorScore, 3.0);
  assert.equal(weak.latencyScore, 0); // latency 190 < 300 target -> 0
  assert.equal(weak.weakness, 1.5); // 0.5 * 0 + 0.5 * 3.0 = 1.5
});

test('profile 3: Slow-accurate profile holds difficulty and flags latency weakness', () => {
  // Slow typist: raw accuracy 98% (>= 95% gate), but net WPM 28 (< 40 target)
  const diff = calculateNextDifficulty({
    currentDifficulty: 1,
    sessionMetrics: { rawAccuracy: 98, netWpm: 28 },
    rules: { targetWpm: 40, rawAccuracyGate: 95 },
  });
  assert.equal(diff.difficulty, 1);
  assert.equal(diff.changed, false);
  assert.equal(diff.reasonCode, 'DIFFICULTY_HELD_SPEED');

  // Key evidence has high accuracy but high latency (450 ms > 360 ms limit)
  const slowAccurateKey = {
    key: 'd',
    status: 'in_progress',
    attempts: 40,
    latencySamples: 40,
    sessions: 2,
    accuracy: 99,
    avgMs: 450,
  };

  // Mastery must NOT be awarded because latency 450 ms exceeds 1.2 * 300 ms = 360 ms
  assert.equal(checkKeyMastery(slowAccurateKey, { targetWpm: 40 }), false);

  // Weakness analysis flags latency component
  const weak = calculateWeakness(slowAccurateKey, { targetWpm: 40 });
  assert.equal(weak.isUnknown, false);
  // (450 - 300) / 300 = 0.5 latencyScore
  assert.equal(weak.latencyScore, 0.5);
  assert.equal(weak.weakness > 0, true);
});

test('profile 4: Uneven-key profile unlocks groups only when prerequisites are satisfied', () => {
  const groups = [
    { id: 1, name: 'Home', keys: 'fj', prerequisiteId: null },
    { id: 2, name: 'Top', keys: 'gh', prerequisiteId: 1 },
  ];

  const unevenKeys = [
    { key: 'f', status: 'mastered', attempts: 50, latencySamples: 50, sessions: 3, accuracy: 98, avgMs: 250 },
    { key: 'j', status: 'in_progress', attempts: 20, latencySamples: 20, sessions: 1, accuracy: 97, avgMs: 380 },
    { key: 'g', status: 'locked', attempts: 0, latencySamples: 0, sessions: 0, accuracy: null, avgMs: null },
    { key: 'h', status: 'locked', attempts: 0, latencySamples: 0, sessions: 0, accuracy: null, avgMs: null },
  ];

  // 'j' is still in_progress, so 'gh' must NOT unlock
  assert.deepEqual(eligibleUnlocks(groups, unevenKeys), []);

  // Now 'j' completes enough sessions/accuracy to master
  const updatedJ = updateKeyEvidence(
    unevenKeys[1],
    { attempts: 15, errors: 0, timed: 15, totalMs: 3750 }, // 100% accuracy, 250 ms latency
    { masteryAttempts: 30, masteryLatencySamples: 30, masterySessions: 2, targetWpm: 40, passed: true },
  );
  assert.equal(updatedJ.status, 'mastered');

  const afterMastery = [
    unevenKeys[0],
    updatedJ,
    unevenKeys[2],
    unevenKeys[3],
  ];

  // Now prerequisite group 1 is completely mastered: 'gh' unlocks!
  const unlocks = eligibleUnlocks(groups, afterMastery);
  assert.deepEqual(unlocks, ['g', 'h']);
});

// ---------------------------------------------------------------------------
// 8. Recommendation and Shared DTO Contracts (SYS-22, SYS-23)
// ---------------------------------------------------------------------------

test('recommendNext emits explainable stable reason codes and backward-compatible reasons', () => {
  // First-time student recommendation
  const placementRec = recommendNext({ placementDone: false, completedSessions: 0, keys: [] });
  assert.equal(placementRec.activity, 'placement');
  assert.equal(placementRec.reasonCode, 'PLACEMENT_RECOMMENDED');

  // Due review recommendation
  const reviewRec = recommendNext({
    placementDone: true,
    completedSessions: 5,
    keys: [{ key: 'f', status: 'mastered' }],
    dueReviews: ['f'],
  });
  assert.equal(reviewRec.activity, 'review');
  assert.equal(reviewRec.reasonCode, 'REVIEW_DUE');

  // Incomplete evidence recommendation
  const gatherRec = recommendNext({
    placementDone: true,
    completedSessions: 3,
    keys: [{ key: 'f', status: 'in_progress', accuracy: null, avgMs: null }],
  });
  assert.equal(gatherRec.activity, 'practice');
  assert.equal(gatherRec.reasonCode, 'GATHER_EVIDENCE');

  // Weak key practice recommendation
  const weakRec = recommendNext({
    placementDone: true,
    completedSessions: 3,
    keys: [
      { key: 'f', status: 'in_progress', accuracy: 96, avgMs: 250 },
      { key: 'j', status: 'in_progress', accuracy: 89, avgMs: 400 },
    ],
  });
  assert.equal(weakRec.activity, 'practice');
  assert.equal(weakRec.reasonCode, 'WEAK_KEY_PRACTICE');
  assert.equal(weakRec.weakestKey, 'j');

  // All mastered free practice recommendation (timed tests retired in v2)
  const masteredRec = recommendNext({
    placementDone: true,
    completedSessions: 10,
    keys: [{ key: 'f', status: 'mastered' }, { key: 'j', status: 'mastered' }],
  });
  assert.equal(masteredRec.activity, 'practice');
  assert.equal(masteredRec.reasonCode, 'ALL_MASTERED');
});

test('shared adaptive DTO schemas validate valid payloads and reject invalid structures', () => {
  const validKeyStat = {
    key: 'a',
    status: 'in_progress',
    accuracy: 94.5,
    avgMs: 275.2,
    attempts: 45,
    latencySamples: 40,
    sessions: 2,
    reviewDue: false,
  };
  assert.equal(keyStatSchema.safeParse(validKeyStat).success, true);

  const validPairStat = {
    pair: 'th',
    accuracy: 98.0,
    avgMs: 190.0,
    attempts: 25,
    latencySamples: 25,
    sessions: 3,
  };
  assert.equal(pairStatSchema.safeParse(validPairStat).success, true);

  const invalidPair = { pair: 'toolong', accuracy: 90, avgMs: 200, attempts: 5, latencySamples: 5, sessions: 1 };
  assert.equal(pairStatSchema.safeParse(invalidPair).success, false);

  assert.equal(difficultyLevelSchema.safeParse(2).success, true);
  assert.equal(difficultyLevelSchema.safeParse(4).success, false);

  assert.equal(adaptiveReasonCodeSchema.safeParse('DIFFICULTY_INCREASED').success, true);
  assert.equal(adaptiveReasonCodeSchema.safeParse('UNKNOWN_REASON').success, false);

  const validEvent = {
    engineVersion: 'typeflow-adaptive-v1',
    reasonCode: 'DIFFICULTY_INCREASED',
    reason: 'Met 95% accuracy gate and 40 WPM target.',
    previousDifficulty: 1,
    difficulty: 2,
    focusKeys: ['f', 'j', 'd'],
    focusPairs: ['fj'],
  };
  assert.equal(adaptiveEventSchema.safeParse(validEvent).success, true);

  const validRecommendation = {
    activity: 'review',
    reason: 'Review due for: f.',
    reasonCode: 'REVIEW_DUE',
    reasonParams: { keys: ['f'] },
  };
  assert.equal(recommendationSchema.safeParse(validRecommendation).success, true);
});
