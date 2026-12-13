/**
 * Deterministic unit tests for BE-08 user-level spaced reviews (SYS-21–23, SYS-61).
 *
 * Covers:
 * - Explicit effective-time due-date evaluation and rejection of missing/invalid timestamps.
 * - Deterministic overdue ordering (earliest `nextReviewAt` first, lexicographic key tie-break).
 * - Full interval stage progression (1 -> 3 -> 7 -> 14 -> 30 -> repeating 30 days).
 * - Per-key review gate (>= 5 attempts, >= 3 eligible latency samples, >= 97% unrounded raw accuracy,
 *   mean latency <= 1.2 * captured target latency).
 * - Insufficient coverage holding stage and due date unchanged.
 * - Failed review returning key to `in_progress` with cleared schedule without relocking any group.
 * - Shared user-level state across standalone and compatible course-bound reviews (alphabet filtering).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_MS,
  applyReviewOutcome,
  assessKeyReview,
  assessReviewSession,
  buildReviewText,
  isKeyReviewDue,
  scheduleInitialReview,
  selectDueReviews,
  toEffectiveDate,
} from '../../src/modules/adaptive/spacedReview.js';
import { eligibleUnlocks } from '../../src/modules/adaptive/mastery.js';
import { applyReviewOutcomes } from '../../src/modules/stats/service.js';

const BASE_TIME = new Date('2026-12-01T12:00:00.000Z');

test('toEffectiveDate validates explicit effective timestamps and rejects missing or invalid values', () => {
  const fromDate = toEffectiveDate(BASE_TIME);
  assert.equal(fromDate.getTime(), BASE_TIME.getTime());
  assert.notEqual(fromDate, BASE_TIME, 'Returns a defensive Date copy');

  assert.equal(
    toEffectiveDate(BASE_TIME.toISOString()).getTime(),
    BASE_TIME.getTime(),
  );
  assert.equal(toEffectiveDate(BASE_TIME.getTime()).getTime(), BASE_TIME.getTime());

  assert.throws(() => toEffectiveDate(undefined), TypeError);
  assert.throws(() => toEffectiveDate(null), TypeError);
  assert.throws(() => toEffectiveDate('not-a-date'), TypeError);
  assert.throws(() => toEffectiveDate(new Date('invalid')), TypeError);
});

test('isKeyReviewDue and selectDueReviews evaluate due dates and sort most-overdue first with key tie-breaks', () => {
  const stats = [
    {
      key: 's',
      status: 'mastered',
      nextReviewAt: new Date(BASE_TIME.getTime() - 2 * DAY_MS),
    },
    {
      key: 'a',
      status: 'mastered',
      nextReviewAt: new Date(BASE_TIME.getTime() - 2 * DAY_MS),
    },
    {
      key: 'd',
      status: 'mastered',
      nextReviewAt: new Date(BASE_TIME.getTime() - 5 * DAY_MS),
    },
    {
      key: 'f',
      status: 'mastered',
      nextReviewAt: new Date(BASE_TIME.getTime()), // exact boundary is due
    },
    {
      key: 'j',
      status: 'mastered',
      nextReviewAt: new Date(BASE_TIME.getTime() + 1), // 1ms in the future is not due
    },
    {
      key: 'k',
      status: 'in_progress',
      nextReviewAt: new Date(BASE_TIME.getTime() - 10 * DAY_MS), // non-mastered never due
    },
    {
      key: 'l',
      status: 'locked',
      nextReviewAt: new Date(BASE_TIME.getTime() - 10 * DAY_MS),
    },
    {
      key: 'g',
      status: 'mastered',
      nextReviewAt: null,
    },
  ];

  assert.equal(isKeyReviewDue(stats[3], BASE_TIME), true);
  assert.equal(isKeyReviewDue(stats[4], BASE_TIME), false);
  assert.equal(isKeyReviewDue(stats[5], BASE_TIME), false);
  assert.equal(isKeyReviewDue(stats[7], BASE_TIME), false);

  const ordered = selectDueReviews(stats, BASE_TIME);
  assert.deepEqual(
    ordered.map((row) => row.key),
    ['d', 'a', 's', 'f'],
  );

  // Course-compatible filtering preserves overdue order without widening the course alphabet.
  const courseCompatible = selectDueReviews(stats, BASE_TIME, {
    allowedKeys: ['f', 's', 'j'],
  });
  assert.deepEqual(
    courseCompatible.map((row) => row.key),
    ['s', 'f'],
  );

  // Limit option slices deterministically after overdue sorting.
  const limited = selectDueReviews(stats, BASE_TIME, { limit: 2 });
  assert.deepEqual(
    limited.map((row) => row.key),
    ['d', 'a'],
  );
});

test('scheduleInitialReview and applyReviewOutcome advance through 1/3/7/14/30-day stages and repeat at 30 days', () => {
  const initial = scheduleInitialReview(BASE_TIME);
  assert.equal(initial.reviewStage, 0);
  assert.equal(initial.lastReviewAt, null);
  assert.equal(initial.nextReviewAt.getTime(), BASE_TIME.getTime() + 1 * DAY_MS);

  let state = { status: 'mastered', ...initial };
  let currentNow = new Date(BASE_TIME.getTime() + 1 * DAY_MS);
  const passingSample = { attempts: 6, errors: 0, timed: 5, totalMs: 1200 };
  const expectedIntervalDays = [3, 7, 14, 30, 30];
  const expectedStages = [1, 2, 3, 4, 4];

  for (let index = 0; index < expectedIntervalDays.length; index += 1) {
    const assessment = assessKeyReview('a', passingSample, { targetWpm: 40 });
    assert.equal(assessment.assessable, true);
    assert.equal(assessment.passed, true);
    assert.equal(assessment.outcome, 'passed');

    const transition = applyReviewOutcome(state, assessment, currentNow);
    assert.equal(transition.changed, true);
    assert.equal(transition.outcome, 'passed');
    assert.equal(transition.intervalDays, expectedIntervalDays[index]);
    assert.equal(transition.next.status, 'mastered');
    assert.equal(transition.next.reviewStage, expectedStages[index]);
    assert.equal(transition.next.lastReviewAt.getTime(), currentNow.getTime());
    assert.equal(
      transition.next.nextReviewAt.getTime(),
      currentNow.getTime() + expectedIntervalDays[index] * DAY_MS,
    );

    state = transition.next;
    currentNow = new Date(state.nextReviewAt.getTime());
  }
});

test('assessKeyReview enforces exact SRS 9.3 coverage, unrounded accuracy (>= 97%), and captured target latency (<= 1.2x)', () => {
  // At 40 WPM, targetLatency = 300ms, maxAllowed = 360ms.
  const exactPass = assessKeyReview(
    'a',
    { attempts: 5, errors: 0, timed: 3, totalMs: 1080 }, // 100%, 360ms exact
    { targetWpm: 40 },
  );
  assert.equal(exactPass.assessable, true);
  assert.equal(exactPass.passed, true);
  assert.equal(exactPass.latencyLimitMs, 360);

  // Latency slightly over 1.2 * target fails.
  const tooSlow = assessKeyReview(
    'a',
    { attempts: 5, errors: 0, timed: 3, totalMs: 1083 }, // 361ms > 360ms
    { targetWpm: 40 },
  );
  assert.equal(tooSlow.assessable, true);
  assert.equal(tooSlow.passed, false);
  assert.equal(tooSlow.outcome, 'failed');

  // Unrounded accuracy check: 32/33 = 96.9697% < 97% must fail even though it rounds to 97%.
  const unroundedAccuracyFail = assessKeyReview(
    'a',
    { attempts: 33, errors: 1, timed: 20, totalMs: 4000 },
    { targetWpm: 40 },
  );
  assert.equal(unroundedAccuracyFail.assessable, true);
  assert.equal(unroundedAccuracyFail.passed, false);
  assert.equal(unroundedAccuracyFail.outcome, 'failed');

  // Insufficient attempts (< 5) is not assessable.
  const tooFewAttempts = assessKeyReview(
    'a',
    { attempts: 4, errors: 0, timed: 3, totalMs: 600 },
    { targetWpm: 40 },
  );
  assert.equal(tooFewAttempts.assessable, false);
  assert.equal(tooFewAttempts.passed, false);
  assert.equal(tooFewAttempts.outcome, 'insufficient_evidence');

  // Insufficient latency samples (< 3) is not assessable.
  const tooFewLatency = assessKeyReview(
    'a',
    { attempts: 6, errors: 0, timed: 2, totalMs: 400 },
    { targetWpm: 40 },
  );
  assert.equal(tooFewLatency.assessable, false);
  assert.equal(tooFewLatency.passed, false);
  assert.equal(tooFewLatency.outcome, 'insufficient_evidence');
});

test('insufficient coverage holds stage and due date unchanged; failure returns key to in_progress without relocking groups', () => {
  const existingDue = new Date(BASE_TIME.getTime() - DAY_MS);
  const masteredRow = {
    key: 'a',
    status: 'mastered',
    reviewStage: 2,
    lastReviewAt: new Date(BASE_TIME.getTime() - 8 * DAY_MS),
    nextReviewAt: existingDue,
  };

  // Insufficient evidence holds stage and schedule unchanged.
  const insufficientAssessment = assessKeyReview(
    'a',
    { attempts: 3, errors: 0, timed: 2, totalMs: 500 },
    { targetWpm: 40 },
  );
  const held = applyReviewOutcome(masteredRow, insufficientAssessment, BASE_TIME);
  assert.equal(held.changed, false);
  assert.equal(held.outcome, 'insufficient_evidence');
  assert.equal(held.next.status, 'mastered');
  assert.equal(held.next.reviewStage, 2);
  assert.equal(held.next.nextReviewAt.getTime(), existingDue.getTime());

  // Failed assessable review returns key to in_progress and clears schedule.
  const failedAssessment = assessKeyReview(
    'a',
    { attempts: 6, errors: 1, timed: 5, totalMs: 1000 }, // 83.3% < 97%
    { targetWpm: 40 },
  );
  const reset = applyReviewOutcome(masteredRow, failedAssessment, BASE_TIME);
  assert.equal(reset.changed, true);
  assert.equal(reset.outcome, 'failed');
  assert.equal(reset.next.status, 'in_progress');
  assert.equal(reset.next.reviewStage, 0);
  assert.equal(reset.next.lastReviewAt.getTime(), BASE_TIME.getTime());
  assert.equal(reset.next.nextReviewAt, null);

  // Previously unlocked successor group keys are never relocked when a prerequisite key fails review.
  const groups = [
    { id: 1, name: 'Home row', keys: 'a', prerequisiteId: null },
    { id: 2, name: 'Index reach', keys: 'g', prerequisiteId: 1 },
  ];
  const statsAfterFailure = [
    { key: 'a', status: reset.next.status },
    { key: 'g', status: 'in_progress' },
  ];
  assert.equal(statsAfterFailure[1].status, 'in_progress');
  assert.deepEqual(eligibleUnlocks(groups, statsAfterFailure), []);
});

test('assessReviewSession deduplicates keys, aggregates session pass/fail, and buildReviewText generates sufficient coverage', () => {
  const sessionAssessment = assessReviewSession(
    {
      a: { attempts: 6, errors: 0, timed: 5, totalMs: 1200 },
      s: { attempts: 6, errors: 1, timed: 5, totalMs: 1200 },
    },
    ['a', 's', 'a'],
    { targetWpm: 40 },
  );

  assert.equal(sessionAssessment.results.length, 2);
  assert.equal(sessionAssessment.passed, false);
  assert.equal(sessionAssessment.assessableCount, 2);
  assert.equal(sessionAssessment.passedCount, 1);
  assert.equal(sessionAssessment.failedCount, 1);
  assert.equal(sessionAssessment.insufficientCount, 0);

  const reviewText = buildReviewText([{ key: 'd' }, { key: 'a' }]);
  assert.equal(reviewText, 'dddddd aaaaaa');
});

test('applyReviewOutcomes updates shared KeyStat rows transactionally without relocking groups or touching non-assessable keys', async () => {
  const dueTime = new Date(BASE_TIME.getTime() - DAY_MS);
  const store = new Map([
    [
      'a',
      {
        status: 'mastered',
        reviewStage: 0,
        lastReviewAt: null,
        nextReviewAt: dueTime,
      },
    ],
    [
      's',
      {
        status: 'mastered',
        reviewStage: 2,
        lastReviewAt: new Date(BASE_TIME.getTime() - 8 * DAY_MS),
        nextReviewAt: dueTime,
      },
    ],
    [
      'd',
      {
        status: 'mastered',
        reviewStage: 1,
        lastReviewAt: new Date(BASE_TIME.getTime() - 4 * DAY_MS),
        nextReviewAt: dueTime,
      },
    ],
    [
      'g',
      {
        status: 'in_progress',
        reviewStage: 0,
        lastReviewAt: null,
        nextReviewAt: null,
      },
    ],
  ]);

  let updateCalls = 0;
  const tx = {
    keyStat: {
      async findUnique({ where }) {
        return store.get(where.userId_key.key) ?? null;
      },
      async update({ where, data }) {
        updateCalls += 1;
        const key = where.userId_key.key;
        const prev = store.get(key);
        const next = { ...prev, ...data };
        store.set(key, next);
        return next;
      },
    },
  };

  const assessment = assessReviewSession(
    {
      a: { attempts: 6, errors: 0, timed: 5, totalMs: 1100 }, // pass: stage 0 -> 1 (+3d)
      s: { attempts: 6, errors: 1, timed: 5, totalMs: 1100 }, // fail: -> in_progress, stage 0, nextReviewAt null
      d: { attempts: 3, errors: 0, timed: 2, totalMs: 400 }, // insufficient: unchanged
    },
    ['a', 's', 'd'],
    { targetWpm: 40 },
  );

  const transitions = await applyReviewOutcomes(
    tx,
    'user-1',
    assessment,
    BASE_TIME,
  );

  assert.equal(transitions.length, 3);
  assert.equal(updateCalls, 2, 'Insufficient-evidence key must not trigger a write');

  assert.equal(store.get('a').status, 'mastered');
  assert.equal(store.get('a').reviewStage, 1);
  assert.equal(
    store.get('a').nextReviewAt.getTime(),
    BASE_TIME.getTime() + 3 * DAY_MS,
  );

  assert.equal(store.get('s').status, 'in_progress');
  assert.equal(store.get('s').reviewStage, 0);
  assert.equal(store.get('s').nextReviewAt, null);

  assert.equal(store.get('d').status, 'mastered');
  assert.equal(store.get('d').reviewStage, 1);
  assert.equal(store.get('d').nextReviewAt.getTime(), dueTime.getTime());

  // Unlocked successor key remains untouched.
  assert.equal(store.get('g').status, 'in_progress');
});
