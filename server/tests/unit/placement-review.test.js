/**
 * Unit and contract verification tests for FE-17:
 * Placement eligibility/skip, course entry checks, due reviews, and insufficient-coverage states
 * (SYS-16-23, SYS-60-61).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  placementStateSchema,
  courseEntryCheckSchema,
  reviewQueueResponseSchema,
} from '@typeflow/shared';
import {
  fetchPlacementState,
  skipPlacement,
  fetchCourseEntryCheck,
  fetchDueReviews,
  setPlacementScenario,
  setReviewScenario,
  resetPlacementReviewFixtureState,
} from '../../../client/src/api/path.js';
import { createModeLaunchConfig } from '../../../client/src/api/sessions.js';
import { queryKeys } from '../../../client/src/lib/queryKeys.js';
import en from '../../../client/src/i18n/dictionaries/en.json' with { type: 'json' };
import ar from '../../../client/src/i18n/dictionaries/ar.json' with { type: 'json' };

test('placement states are distinct and never award XP, mastery, or course completion (FE-17, SYS-60)', async () => {
  resetPlacementReviewFixtureState();

  const scenarios = ['novice', 'skipped', 'reused_evidence', 'targeted_check', 'completed'];
  const observedStatuses = new Set();

  for (const scenario of scenarios) {
    setPlacementScenario(scenario);
    const { placement, isFixture } = await fetchPlacementState('user-a');
    assert.equal(isFixture, true);
    const parsed = placementStateSchema.safeParse(placement);
    assert.equal(parsed.success, true, `Scenario ${scenario} must match placementStateSchema`);
    assert.equal(placement.awardsRewards, false, 'Placement must never award rewards/XP');
    assert.equal(placement.awardsMastery, false, 'Placement must never award key mastery');
    assert.equal(placement.completesCourse, false, 'Placement must never mark a course complete');
    assert.equal(
      placement.unlocksAdvancedPrerequisites,
      false,
      'Placement state must never locally unlock advanced prerequisites',
    );
    observedStatuses.add(placement.status);
  }

  assert.equal(observedStatuses.size, 5, 'All five placement states must be distinct');
  resetPlacementReviewFixtureState();
});

test('skipping placement opens beginner entry, does not unlock advanced prerequisites, and prevents repeat prompts on login', async () => {
  resetPlacementReviewFixtureState();
  setPlacementScenario('novice');

  const initial = await fetchPlacementState('student-1');
  assert.equal(initial.placement.status, 'eligible');
  assert.equal(initial.placement.shouldPromptOnLogin, true);

  // Skip placement for student-1
  const skipped = await skipPlacement('student-1', 'csrf-token');
  assert.equal(skipped.placement.status, 'skipped');
  assert.equal(skipped.placement.shouldPromptOnLogin, false, 'Must not repeat placement on future logins');
  assert.equal(skipped.placement.approvedBeginnerEntry, true, 'Approved beginner entry must be allowed');
  assert.equal(skipped.placement.unlocksAdvancedPrerequisites, false);

  // Subsequent login / fetch for student-1 stays skipped and never re-prompts
  const afterRelogin = await fetchPlacementState('student-1');
  assert.equal(afterRelogin.placement.status, 'skipped');
  assert.equal(afterRelogin.placement.shouldPromptOnLogin, false);

  // Another student remains unaffected (owner isolation)
  const otherStudent = await fetchPlacementState('student-2');
  assert.equal(otherStudent.placement.status, 'eligible');
  assert.equal(otherStudent.placement.shouldPromptOnLogin, true);

  resetPlacementReviewFixtureState();
});

test('course entry check distinguishes reused evidence, targeted check, and skipped beginner entry (SYS-60, SYS-61)', async () => {
  resetPlacementReviewFixtureState();

  setPlacementScenario('reused_evidence');
  const reused = await fetchCourseEntryCheck('student-1', 'c-foundations-01');
  assert.equal(courseEntryCheckSchema.safeParse(reused.entryCheck).success, true);
  assert.equal(reused.entryCheck.status, 'reused_evidence');
  assert.ok(reused.entryCheck.reusedKeys.length > 0);
  assert.equal(reused.entryCheck.awardsRewards, false);

  setPlacementScenario('targeted_check');
  const targeted = await fetchCourseEntryCheck('student-1', 'c-speed-02');
  assert.equal(targeted.entryCheck.status, 'targeted_check');
  assert.ok(targeted.entryCheck.missingKeys.length > 0);

  setPlacementScenario('skipped');
  const skipped = await fetchCourseEntryCheck('student-1', 'c-speed-02');
  assert.equal(skipped.entryCheck.status, 'skipped_beginner_only');
  assert.equal(skipped.entryCheck.canStartBeginnerEntry, true);
  assert.equal(skipped.entryCheck.unlocksAdvancedPrerequisites, false);

  resetPlacementReviewFixtureState();
});

test('due reviews distinguish weak/due keys from insufficient-coverage explanations and handle empty/error states', async () => {
  resetPlacementReviewFixtureState();

  // Weak & due review + insufficient coverage
  setReviewScenario('weak_review');
  const weakRes = await fetchDueReviews('student-1');
  assert.equal(reviewQueueResponseSchema.safeParse(weakRes.queue).success, true);
  assert.ok(weakRes.queue.dueItems.some((item) => item.status === 'weak'));
  assert.ok(weakRes.queue.dueItems.some((item) => item.status === 'due'));
  assert.ok(
    weakRes.queue.insufficientCoverageItems.every(
      (item) =>
        item.status === 'insufficient_coverage' &&
        item.accuracy === null &&
        item.sampleCount < item.requiredSamples,
    ),
  );

  // Insufficient coverage only
  setReviewScenario('insufficient_coverage');
  const insufRes = await fetchDueReviews('student-1');
  assert.equal(insufRes.queue.dueItems.length, 0);
  assert.ok(insufRes.queue.insufficientCoverageItems.length > 0);

  // Empty queue
  setReviewScenario('empty');
  const emptyRes = await fetchDueReviews('student-1');
  assert.equal(emptyRes.queue.dueItems.length, 0);
  assert.equal(emptyRes.queue.insufficientCoverageItems.length, 0);

  // Error scenario
  setReviewScenario('error');
  await assert.rejects(fetchDueReviews('student-1'), (err) => err.status === 500);

  resetPlacementReviewFixtureState();
});

test('createModeLaunchConfig enforces explicit mode rules without rewarding placement', () => {
  const placementLaunch = createModeLaunchConfig({
    mode: 'placement',
    targetKeys: ['a', 's', 'd', 'f'],
  });
  assert.equal(placementLaunch.sessionMode, 'placement');
  assert.equal(placementLaunch.awardsRewards, false);
  assert.equal(placementLaunch.awardsMastery, false);
  assert.equal(placementLaunch.completesCourse, false);

  const reviewLaunch = createModeLaunchConfig({
    mode: 'review',
    targetKeys: ['r', 'e'],
  });
  assert.equal(reviewLaunch.sessionMode, 'review');
  assert.deepEqual(reviewLaunch.targetKeys, ['r', 'e']);

  assert.throws(() => createModeLaunchConfig({ mode: 'invalid' }), TypeError);
});

test('placement and review query keys isolate accounts and reject invalid course IDs', () => {
  assert.deepEqual(queryKeys.placement('user-1'), ['owner', 'user-1', 'placement', {}]);
  assert.deepEqual(queryKeys.reviews('user-1'), ['owner', 'user-1', 'reviews', {}]);
  assert.deepEqual(queryKeys.courseEntryCheck('user-1', 'c-1'), [
    'owner',
    'user-1',
    'course-entry-check',
    'c-1',
  ]);
  assert.throws(() => queryKeys.courseEntryCheck('user-1', ''), TypeError);
});

test('en.json and ar.json contain matching placement and review translation keys', () => {
  assert.deepEqual(
    Object.keys(en.placement).sort(),
    Object.keys(ar.placement).sort(),
    'placement keys must match across English and Arabic',
  );
  assert.deepEqual(
    Object.keys(en.review).sort(),
    Object.keys(ar.review).sort(),
    'review keys must match across English and Arabic',
  );
});
