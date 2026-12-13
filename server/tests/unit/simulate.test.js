/**
 * Deterministic unit tests for BE-23 reproducible adaptive vs fixed simulation
 * and held-out assessment (SRS §15).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALPHABET_KEYS,
  REPORTING_PROFILES,
  SIMULATION_CONFIG_VERSION,
  TUNING_PROFILES,
  createLatentLearner,
  createSeededRng,
  simulateTypingEvents,
} from '../../src/scripts/simulate/typists.js';
import { runPolicySimulation } from '../../src/scripts/simulate/policies.js';
import {
  HELD_OUT_ASSESSMENT_TEXT,
  evaluateHeldOutAssessment,
  formatEvaluationMarkdown,
  runEvaluationSuite,
  summarizeSeries,
} from '../../src/scripts/simulate/assessment.js';

test('BE-23 tuning and reporting profile sets are disjoint and held-out assessment covers all 26 letters', () => {
  const reportingIds = Object.keys(REPORTING_PROFILES);
  const tuningIds = Object.keys(TUNING_PROFILES);

  assert.deepEqual(
    reportingIds.sort(),
    ['fast-inaccurate', 'novice', 'slow-accurate', 'uneven-keys'],
  );
  assert.ok(tuningIds.length >= 2);
  for (const id of tuningIds) {
    assert.equal(reportingIds.includes(id), false, `Tuning profile ${id} must not overlap reporting`);
  }

  // Common held-out passage must cover every lowercase English letter.
  const heldOutChars = new Set([...HELD_OUT_ASSESSMENT_TEXT]);
  for (const letter of ALPHABET_KEYS) {
    assert.ok(heldOutChars.has(letter), `Held-out assessment missing letter '${letter}'`);
  }
});

test('BE-23 simulation is bit-for-bit reproducible from identical seeds and config version', () => {
  const runA = runEvaluationSuite({
    profileSet: 'reporting',
    seeds: [101, 202],
    sessionsBudget: 6,
  });
  const runB = runEvaluationSuite({
    profileSet: 'reporting',
    seeds: [101, 202],
    sessionsBudget: 6,
  });

  assert.equal(runA.configVersion, SIMULATION_CONFIG_VERSION);
  assert.deepEqual(runA, runB);

  const md = formatEvaluationMarkdown(runA);
  assert.match(md, /be23-sim-v1/);
  assert.match(md, /Novice typist/);
  assert.match(md, /Uneven-key typist/);
});

test('BE-23 learner dynamics are policy-neutral: identical text produces identical latent skill updates', () => {
  const passage = 'asdf jkl asdf jkl';
  const learnerA = createLatentLearner(REPORTING_PROFILES.novice);
  const learnerB = createLatentLearner(REPORTING_PROFILES.novice);

  const eventsA = simulateTypingEvents(passage, learnerA, createSeededRng(77), {
    difficulty: 1,
    learn: true,
  });
  const eventsB = simulateTypingEvents(passage, learnerB, createSeededRng(77), {
    difficulty: 1,
    learn: true,
  });

  assert.deepEqual(eventsA, eventsB);
  assert.deepEqual(learnerA.skills, learnerB.skills);

  // Held-out assessment with learn: false never mutates latent skill.
  const snapshot = structuredClone(learnerA.skills);
  evaluateHeldOutAssessment(learnerA, 99);
  assert.deepEqual(learnerA.skills, snapshot);
});

test('BE-23 adaptive and fixed runs enforce equal budgets, separate course progress, and uncertainty stats', () => {
  const adaptive = runPolicySimulation({
    profile: REPORTING_PROFILES['uneven-keys'],
    policy: 'adaptive',
    seed: 101,
    sessionsBudget: 12,
  });
  const fixed = runPolicySimulation({
    profile: REPORTING_PROFILES['uneven-keys'],
    policy: 'fixed',
    seed: 101,
    sessionsBudget: 12,
  });

  assert.equal(adaptive.sessionsBudget, 12);
  assert.equal(fixed.sessionsBudget, 12);
  assert.equal(
    adaptive.totalTypedChars,
    fixed.totalTypedChars,
    'Adaptive and fixed policies must practice the exact same character budget',
  );
  assert.equal(adaptive.courseProgress.foundationsTotal, 3);
  assert.equal(adaptive.courseProgress.fluencyTotal, 2);
  assert.ok(adaptive.unlockedKeysCount >= 7);
  assert.ok(fixed.unlockedKeysCount >= 7);

  const summary = summarizeSeries([10, 20, 30]);
  assert.equal(summary.n, 3);
  assert.equal(summary.mean, 20);
  assert.equal(summary.sd, 10);
  assert.equal(summary.min, 10);
  assert.equal(summary.max, 30);
  assert.ok(summary.ci95HalfWidth > 0);
});
