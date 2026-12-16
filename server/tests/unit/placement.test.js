/**
 * Unit tests for TypeFlow first-entry placement diagnostic, compatible reassessment,
 * and course entry recommendation (SYS-16, SYS-60, SYS-61, and SRS Section 9.2).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  evaluatePlacementEvidence,
  skipPlacement,
  checkReassessmentEligibility,
  getPlacementPassage,
  BROAD_PLACEMENT_PASSAGE,
  DEFAULT_PLACEMENT_COOLDOWN_MS,
} from '../../src/modules/adaptive/placement.js';

import {
  recommendCourseEntry,
  evaluateLessonExemption,
  transferSkillToEnrollment,
} from '../../src/modules/courses/placement.js';

import {
  placementDecisionSchema,
  courseEntryRecommendationSchema,
  reassessmentEligibilitySchema,
} from '@typeflow/shared';

import { mockCourses } from '../../../client/src/mocks/courses.js';

// ---------------------------------------------------------------------------
// Standard Test Key Groups Fixture
// ---------------------------------------------------------------------------
const testGroups = [
  { id: 1, name: 'Home row anchors', keys: 'asdfjkl;', prerequisiteId: null },
  { id: 2, name: 'Index reaches', keys: 'gh', prerequisiteId: 1 },
  { id: 3, name: 'Top row vowels', keys: 'ru', prerequisiteId: 2 },
  { id: 4, name: 'Bottom row reaches', keys: 'vm', prerequisiteId: 3 },
];

// Helper: build qualifying sample for a set of characters
function buildQualifyingSamples(charString, { attempts = 5, errors = 0, timed = 4, avgMs = 250 } = {}) {
  const result = {};
  for (const char of charString) {
    result[char] = {
      attempts,
      errors,
      timed,
      totalMs: timed * avgMs,
    };
  }
  return result;
}

// ---------------------------------------------------------------------------
// 1. Broad Passage and Alphabet Exception (SYS-16, SYS-60)
// ---------------------------------------------------------------------------

test('broad placement passage covers all 26 lowercase English letters', () => {
  const text = getPlacementPassage();
  assert.equal(typeof text, 'string');
  assert.ok(text.length > 50, 'Placement text must be substantive');

  // Verify full a-z letter coverage
  const letters = new Set(text.replace(/[^a-z]/g, ''));
  assert.equal(letters.size, 26, 'Placement text must cover all 26 English letters');
  assert.equal(text, BROAD_PLACEMENT_PASSAGE);
});

// ---------------------------------------------------------------------------
// 2. Novice Profile Placement Scenario (SRS 9.2, SYS-16)
// ---------------------------------------------------------------------------

test('novice typist scenario: errors and slow latency keep student at beginner home row', () => {
  // Novice typing samples: slow latency (> 360 ms) and multiple errors on home row
  const noviceSamples = {
    a: { attempts: 4, errors: 2, timed: 2, totalMs: 900 }, // 450 ms
    s: { attempts: 3, errors: 1, timed: 1, totalMs: 500 }, // 1 error, only 1 timed
    d: { attempts: 4, errors: 0, timed: 3, totalMs: 1200 }, // 400 ms (> 360 ms limit)
    f: { attempts: 3, errors: 0, timed: 2, totalMs: 800 },
    j: { attempts: 3, errors: 1, timed: 2, totalMs: 800 },
    k: { attempts: 3, errors: 0, timed: 2, totalMs: 700 },
    l: { attempts: 3, errors: 0, timed: 2, totalMs: 750 },
    ';': { attempts: 3, errors: 0, timed: 2, totalMs: 700 },
  };

  const outcome = evaluatePlacementEvidence({
    keySamples: noviceSamples,
    groups: testGroups,
    targetWpm: 40, // targetLatency = 300 ms, maxAllowed = 360 ms
  });

  assert.equal(outcome.status, 'completed');
  assert.equal(outcome.startingLevel, 'beginner');
  assert.equal(outcome.decision, 'beginner_placed');
  assert.equal(outcome.reasonCode, 'BEGINNER_PLACED');

  // Only the initial home row starter group is eligible; successor groups stay locked
  assert.deepEqual(outcome.eligibleGroupIds, [1]);
  assert.deepEqual(outcome.exemptions, []);

  // Starter keys are present in unlockedKeys
  assert.ok(outcome.unlockedKeys.includes('f'));
  assert.ok(outcome.unlockedKeys.includes('j'));
  // Reach and top-row keys remain locked
  assert.ok(!outcome.unlockedKeys.includes('g'));
  assert.ok(!outcome.unlockedKeys.includes('r'));
});

// ---------------------------------------------------------------------------
// 3. Experienced Typist Scenario (SRS 9.2, SYS-60)
// ---------------------------------------------------------------------------

test('experienced typist scenario: verified competence unlocks successor groups in DAG order', () => {
  // Experienced typist: >= 3 attempts, 0 errors, >= 2 latency samples, latency <= 360 ms across groups 1 and 2
  const experiencedSamples = {
    ...buildQualifyingSamples('asdfjkl;', { attempts: 6, errors: 0, timed: 4, avgMs: 220 }),
    ...buildQualifyingSamples('gh', { attempts: 5, errors: 0, timed: 4, avgMs: 240 }),
    ...buildQualifyingSamples('ru', { attempts: 2, errors: 0, timed: 1, avgMs: 250 }), // Group 3 has sparse attempts
  };

  const outcome = evaluatePlacementEvidence({
    keySamples: experiencedSamples,
    groups: testGroups,
    targetWpm: 40,
  });

  assert.equal(outcome.status, 'completed');
  assert.equal(outcome.decision, 'exemptions_granted');
  assert.equal(outcome.startingLevel, 'intermediate');
  assert.equal(outcome.reasonCode, 'INTERMEDIATE_PLACED');

  // Group 1 passed -> unlocks Group 2 ('gh')
  // Group 2 passed -> unlocks Group 3 ('ru')
  // Group 3 has only 2 attempts on 'ru' -> fails prerequisite rule -> Group 4 ('vm') stays locked
  assert.ok(outcome.eligibleGroupIds.includes(1));
  assert.ok(outcome.eligibleGroupIds.includes(2));
  assert.ok(outcome.eligibleGroupIds.includes(3));
  assert.ok(!outcome.eligibleGroupIds.includes(4), 'Group 4 must remain locked when Group 3 has sparse samples');

  assert.equal(outcome.exemptions.length, 2);
  assert.equal(outcome.exemptions[0].groupId, 2);
  assert.equal(outcome.exemptions[1].groupId, 3);

  // Group 2 and 3 keys are unlocked
  assert.ok(outcome.unlockedKeys.includes('g'));
  assert.ok(outcome.unlockedKeys.includes('h'));
  assert.ok(outcome.unlockedKeys.includes('r'));
  assert.ok(outcome.unlockedKeys.includes('u'));
  assert.ok(!outcome.unlockedKeys.includes('v'));
  assert.ok(!outcome.unlockedKeys.includes('m'));
});

// ---------------------------------------------------------------------------
// 4. Prerequisite Order Enforcement and Sparse Evidence Rule (SRS 9.2)
// ---------------------------------------------------------------------------

test('prerequisite order: failing an intermediate group halts further unlocking', () => {
  // Group 1 has 1 error on 'a' (fails skip rule)
  // Even though Group 2 and 3 have perfect samples, they must NOT unlock because Group 1 failed
  const brokenChainSamples = {
    ...buildQualifyingSamples('asdfjkl;', { attempts: 5, errors: 0, timed: 4, avgMs: 200 }),
    a: { attempts: 5, errors: 1, timed: 3, totalMs: 600 }, // 1 error on 'a'!
    ...buildQualifyingSamples('gh', { attempts: 5, errors: 0, timed: 4, avgMs: 200 }),
    ...buildQualifyingSamples('ru', { attempts: 5, errors: 0, timed: 4, avgMs: 200 }),
  };

  const outcome = evaluatePlacementEvidence({
    keySamples: brokenChainSamples,
    groups: testGroups,
    targetWpm: 40,
  });

  // Group 1 had an error on 'a', so Group 2 cannot unlock, nor can Group 3 or 4
  assert.deepEqual(outcome.eligibleGroupIds, [1]);
  assert.deepEqual(outcome.exemptions, []);
  assert.equal(outcome.startingLevel, 'beginner');
});

test('sparse evidence (< 3 attempts or < 2 latency samples) never unlocks successor groups', () => {
  // Every key has only 2 attempts (insufficient evidence)
  const sparseSamples = buildQualifyingSamples('asdfjkl;ghruvm', {
    attempts: 2,
    errors: 0,
    timed: 2,
    avgMs: 200,
  });

  const outcome = evaluatePlacementEvidence({
    keySamples: sparseSamples,
    groups: testGroups,
    targetWpm: 40,
  });

  // Sparse evidence must not imply mastery or unlock groups
  assert.deepEqual(outcome.eligibleGroupIds, [1]);
  assert.deepEqual(outcome.exemptions, []);
});

// ---------------------------------------------------------------------------
// 5. Skip Placement to Beginner (SYS-16, SYS-60)
// ---------------------------------------------------------------------------

test('skipPlacement places learner at home row starter groups without fabricated evidence', () => {
  const skip = skipPlacement({ groups: testGroups });

  assert.equal(skip.status, 'skipped');
  assert.equal(skip.decision, 'skipped');
  assert.equal(skip.startingLevel, 'beginner');
  assert.equal(skip.reasonCode, 'PLACEMENT_SKIPPED');
  assert.deepEqual(skip.eligibleGroupIds, [1]);
  assert.deepEqual(skip.exemptions, []);
  assert.ok(skip.unlockedKeys.includes('f'));
  assert.ok(skip.unlockedKeys.includes('j'));
  assert.ok(!skip.unlockedKeys.includes('g'));
});

// ---------------------------------------------------------------------------
// 6. Reassessment Cooldown Policy
// ---------------------------------------------------------------------------

test('checkReassessmentEligibility enforces 24-hour rate-limiting reattempt policy', () => {
  const baseTime = new Date('2026-10-15T12:00:00Z');

  // First time learner (lastPlacementAt is null) -> allowed immediately
  const firstTime = checkReassessmentEligibility({ lastPlacementAt: null, now: baseTime });
  assert.equal(firstTime.allowed, true);
  assert.equal(firstTime.remainingMs, 0);

  // Attempt 2 hours later -> blocked by cooldown
  const twoHoursLater = new Date('2026-10-15T14:00:00Z');
  const blocked = checkReassessmentEligibility({
    lastPlacementAt: baseTime,
    now: twoHoursLater,
    cooldownMs: DEFAULT_PLACEMENT_COOLDOWN_MS,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reasonCode, 'PLACEMENT_COOLDOWN_ACTIVE');
  assert.ok(blocked.remainingMs > 0);
  assert.equal(blocked.nextAllowedAt.toISOString(), '2026-10-16T12:00:00.000Z');

  // Attempt 25 hours later -> allowed!
  const nextDay = new Date('2026-10-16T13:00:00Z');
  const allowed = checkReassessmentEligibility({
    lastPlacementAt: baseTime,
    now: nextDay,
    cooldownMs: DEFAULT_PLACEMENT_COOLDOWN_MS,
  });
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.remainingMs, 0);
});

// ---------------------------------------------------------------------------
// 7. Preserving Established Learning on Reassessment (SYS-60, SYS-61)
// ---------------------------------------------------------------------------

test('reassessment preserves established mastery and unlocked keys against sparse/poor samples', () => {
  // Returning student has already mastered 'f', 'j', 'd', 'k' and unlocked 'gh'
  const currentStats = [
    { key: 'f', status: 'mastered', attempts: 50, latencySamples: 50, sessions: 3, accuracy: 98, avgMs: 210 },
    { key: 'j', status: 'mastered', attempts: 50, latencySamples: 50, sessions: 3, accuracy: 99, avgMs: 200 },
    { key: 'g', status: 'in_progress', attempts: 15, latencySamples: 15, sessions: 2, accuracy: 95, avgMs: 260 },
    { key: 'h', status: 'in_progress', attempts: 15, latencySamples: 15, sessions: 2, accuracy: 94, avgMs: 270 },
  ];

  // Reassessment has a sparse or poor sample on 'f' (e.g. accidental typo)
  const messyReassessmentSamples = {
    f: { attempts: 3, errors: 2, timed: 1, totalMs: 400 }, // Typo on 'f'
    j: { attempts: 4, errors: 0, timed: 4, totalMs: 800 },
  };

  const outcome = evaluatePlacementEvidence({
    keySamples: messyReassessmentSamples,
    groups: testGroups,
    currentStats,
    targetWpm: 40,
  });

  // Reassessment must NEVER demote already mastered or unlocked keys
  assert.ok(outcome.unlockedKeys.includes('f'), 'Mastered key f must remain unlocked');
  assert.ok(outcome.unlockedKeys.includes('j'), 'Mastered key j must remain unlocked');
  assert.ok(outcome.unlockedKeys.includes('g'), 'Prior in_progress key g must remain unlocked');
  assert.ok(outcome.unlockedKeys.includes('h'), 'Prior in_progress key h must remain unlocked');
});

// ---------------------------------------------------------------------------
// 8. Course Entry Recommendation and Dev 4 Interface (SYS-58, SYS-61)
// ---------------------------------------------------------------------------

test('recommendCourseEntry directs novice to beginner entry and experienced to resume point', () => {
  const foundationsCourse = mockCourses[0];

  // 1. Novice or skipped diagnostic -> starts at first lesson of unit 1
  const noviceRec = recommendCourseEntry({
    course: foundationsCourse,
    userSkillProfile: { keys: [] },
    placementDecision: { status: 'skipped' },
  });
  assert.equal(noviceRec.startingLessonId, 'l-foundations-101');
  assert.equal(noviceRec.actionLabel, 'Start Lesson');
  assert.equal(noviceRec.reasonCode, 'BEGINNER_ENTRY');
  assert.deepEqual(noviceRec.exemptLessonIds, []);

  // 2. Experienced typist with qualifying evidence on ASDF
  const experiencedSkill = {
    keys: [
      { key: 'a', status: 'in_progress', attempts: 5, accuracy: 98 },
      { key: 's', status: 'in_progress', attempts: 5, accuracy: 98 },
      { key: 'd', status: 'in_progress', attempts: 5, accuracy: 98 },
      { key: 'f', status: 'in_progress', attempts: 5, accuracy: 98 },
    ],
  };

  const experiencedRec = recommendCourseEntry({
    course: foundationsCourse,
    userSkillProfile: experiencedSkill,
    placementDecision: { status: 'completed', startingLevel: 'intermediate' },
  });

  // Lesson 101 introduces ['a', 's', 'd', 'f'], so it qualifies for placement exemption!
  assert.ok(experiencedRec.exemptLessonIds.includes('l-foundations-101'));
  // Starting lesson moves forward to lesson 102
  assert.equal(experiencedRec.startingLessonId, 'l-foundations-102');
  assert.equal(experiencedRec.actionLabel, 'Resume Lesson');
  assert.equal(experiencedRec.reasonCode, 'PLACEMENT_EXEMPTIONS_GRANTED');
});

test('evaluateLessonExemption never exempts assessment checkpoints (SYS-60, SYS-64)', () => {
  const checkpointLesson = {
    id: 'l-foundations-104',
    title: 'Home Row Checkpoint',
    type: 'checkpoint',
    keysIntroduced: ['a', 's', 'd', 'f'],
  };

  const fullSkill = {
    keys: [
      { key: 'a', status: 'mastered', attempts: 50, accuracy: 100 },
      { key: 's', status: 'mastered', attempts: 50, accuracy: 100 },
      { key: 'd', status: 'mastered', attempts: 50, accuracy: 100 },
      { key: 'f', status: 'mastered', attempts: 50, accuracy: 100 },
    ],
  };

  const result = evaluateLessonExemption(checkpointLesson, fullSkill);
  // Checkpoints cannot be skipped from placement alone
  assert.equal(result.exempt, false);
  assert.equal(result.status, 'locked');
});

test('transferSkillToEnrollment maps evidence without resetting skill or auto-completing course', () => {
  const foundationsCourse = mockCourses[0];
  const userSkill = {
    keys: [
      { key: 'a', status: 'mastered', attempts: 50, accuracy: 98 },
      { key: 's', status: 'mastered', attempts: 50, accuracy: 98 },
      { key: 'd', status: 'mastered', attempts: 50, accuracy: 98 },
      { key: 'f', status: 'mastered', attempts: 50, accuracy: 98 },
    ],
  };

  const transferred = transferSkillToEnrollment({
    course: foundationsCourse,
    userSkillProfile: userSkill,
    enrollment: { id: 'enr-test-1', status: 'active', completedLessonIds: [] },
  });

  assert.equal(transferred.courseId, foundationsCourse.id);
  assert.equal(transferred.enrollmentId, 'enr-test-1');
  assert.ok(transferred.placementExemptionsCount > 0);
  // Completed lessons count must be 0 (exemptions are distinct from completed lessons)
  assert.equal(transferred.completedLessonsCount, 0);
  assert.equal(transferred.progressPercent, 0);

  // Lesson 101 has status 'placement-exempt'
  const lesson101 = transferred.units[0].lessons[0];
  assert.equal(lesson101.status, 'placement-exempt');
  assert.notEqual(lesson101.status, 'completed');
});

// ---------------------------------------------------------------------------
// 9. Shared DTO Validation
// ---------------------------------------------------------------------------

test('shared placement DTO schemas validate valid objects and reject invalid shapes', () => {
  const validDecision = {
    status: 'completed',
    decision: 'exemptions_granted',
    startingLevel: 'intermediate',
    eligibleGroupIds: [1, 2],
    unlockedKeys: ['a', 's', 'd', 'f', 'g', 'h'],
    exemptions: [
      {
        groupId: 2,
        groupName: 'Index reaches',
        prerequisiteId: 1,
        reason: 'Diagnostic verified competence.',
      },
    ],
    reasonCode: 'INTERMEDIATE_PLACED',
    reason: 'Diagnostic confirmed competence on 1 prerequisite key group.',
  };
  assert.equal(placementDecisionSchema.safeParse(validDecision).success, true);

  const invalidDecision = { ...validDecision, startingLevel: 'expert' }; // invalid enum
  assert.equal(placementDecisionSchema.safeParse(invalidDecision).success, false);

  const validRec = {
    courseId: 'c-foundations-01',
    startingLessonId: 'l-foundations-102',
    startingUnitId: 'u-foundations-01',
    actionLabel: 'Resume Lesson',
    reasonCode: 'PLACEMENT_EXEMPTIONS_GRANTED',
    reason: 'Exempt based on placement diagnostic.',
    exemptLessonIds: ['l-foundations-101'],
    requiresEntryCheck: false,
  };
  assert.equal(courseEntryRecommendationSchema.safeParse(validRec).success, true);

  const validReassessment = {
    allowed: false,
    remainingMs: 3600000,
    nextAllowedAt: '2026-10-16T12:00:00.000Z',
    reasonCode: 'PLACEMENT_COOLDOWN_ACTIVE',
    reason: 'Reassessment cooldown active.',
  };
  assert.equal(reassessmentEligibilitySchema.safeParse(validReassessment).success, true);
});
