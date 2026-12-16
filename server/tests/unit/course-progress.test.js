/**
 * Unit tests for BE-13: Course objective evaluation and compatible evidence transfer.
 * Verifies SRS Section 9.6 and SYS-59, SYS-60, SYS-61, SYS-64.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COURSE_EXEMPTION_POLICY_VERSION,
  DEFAULT_EVIDENCE_MAX_AGE_MS,
  resolveLessonAlphabet,
  assessLessonSkillEvidence,
  evaluateAuditableExemption,
  evaluateObjectiveCompletion,
  isCourseCompleted,
  evaluateCourseProgress,
  evaluateCourseSessionEffect,
} from '../../src/modules/courses/progress.js';
import {
  evaluateLessonExemption,
  transferSkillToEnrollment,
} from '../../src/modules/courses/placement.js';
import { buildEnrollmentPath } from '../../src/modules/courses/path.js';
import {
  coursePathResponseSchema,
  objectiveProvenanceSchema,
  courseObjectiveEvaluationSchema,
} from '@typeflow/shared';

function makeFoundationsCourse() {
  return {
    id: 'c-foundations',
    versionId: 'cv-foundations-1',
    title: 'Foundations of Touch Typing',
    units: [
      {
        id: 'u-1',
        unitIndex: 0,
        title: 'Home Row',
        lessons: [
          {
            id: 'l-101',
            lessonIndex: 0,
            title: 'Anchors F and J',
            type: 'lesson',
            keysIntroduced: ['f', 'j'],
            completionCriteria: { minAccuracy: 95 },
          },
          {
            id: 'l-102',
            lessonIndex: 1,
            title: 'Middle Keys D and K',
            type: 'practice',
            keysIntroduced: ['d', 'k'],
            completionCriteria: { minAccuracy: 95, minSessions: 2 },
          },
          {
            id: 'l-103',
            lessonIndex: 2,
            title: 'Outer Keys A and S',
            type: 'lesson',
            keysIntroduced: ['a', 's'],
            completionCriteria: { minAccuracy: 95 },
          },
          {
            id: 'l-104',
            lessonIndex: 3,
            title: 'Home Row Checkpoint',
            type: 'checkpoint',
            keysIntroduced: ['a', 's', 'd', 'f', 'j', 'k'],
            completionCriteria: { minAccuracy: 95, targetWpm: 35 },
          },
        ],
      },
    ],
  };
}

function makeCodingCourse() {
  return {
    id: 'c-coding',
    versionId: 'cv-coding-1',
    title: 'Code & Symbols Fluency',
    units: [
      {
        id: 'u-c1',
        unitIndex: 0,
        title: 'Home Row Speed & Brackets',
        lessons: [
          {
            id: 'l-c101',
            lessonIndex: 0,
            title: 'Home Row Fluency',
            type: 'lesson',
            keysIntroduced: ['f', 'j'],
            completionCriteria: { minAccuracy: 95, targetWpm: 45 },
          },
          {
            id: 'l-c102',
            lessonIndex: 1,
            title: 'Bracket Pairs',
            type: 'lesson',
            keysIntroduced: ['[', ']'],
            completionCriteria: { minAccuracy: 95 },
          },
          {
            id: 'l-c103',
            lessonIndex: 2,
            title: 'Code Checkpoint',
            type: 'checkpoint',
            keysIntroduced: ['f', 'j', '[', ']'],
            completionCriteria: { minAccuracy: 95, targetWpm: 40 },
          },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 1. Distinct States & Minimal Provenance Evaluation (SYS-59, SYS-64)
// ---------------------------------------------------------------------------

test('keeps locked, available, in-progress, completed, and placement-exempt states distinct', () => {
  const course = makeFoundationsCourse();
  const version = { id: course.versionId, courseId: course.id, title: course.title, units: course.units };
  const enrollment = {
    id: 'enr-1',
    courseId: course.id,
    courseVersionId: course.versionId,
    status: 'active',
    completedLessonIds: ['l-101'],
    placementExemptLessonIds: ['l-103'],
    inProgressLessonIds: ['l-102'],
    objectiveProgress: [
      {
        lessonId: 'l-101',
        status: 'completed',
        contributingSessionIds: ['sess-1'],
        attempts: 1,
        passedSessions: 1,
        bestAccuracy: 98,
        bestNetWpm: 42,
        lastEvaluatedAt: '2026-12-01T10:00:00.000Z',
        exemptionPolicy: null,
      },
      {
        lessonId: 'l-102',
        status: 'in-progress',
        contributingSessionIds: ['sess-2'],
        attempts: 1,
        passedSessions: 1,
        bestAccuracy: 96,
        bestNetWpm: 38,
        lastEvaluatedAt: '2026-12-01T10:15:00.000Z',
        exemptionPolicy: null,
      },
    ],
  };

  // Add a fifth lesson after checkpoint so locked state is also demonstrated alongside available
  const extendedCourse = {
    ...course,
    units: [
      {
        ...course.units[0],
        lessons: [
          ...course.units[0].lessons,
          {
            id: 'l-105',
            lessonIndex: 4,
            title: 'Top Row Intro',
            type: 'lesson',
            keysIntroduced: ['r', 'u'],
          },
        ],
      },
    ],
  };

  const progress = evaluateCourseProgress({
    course: extendedCourse,
    version: { ...version, units: extendedCourse.units },
    enrollment,
  });

  courseObjectiveEvaluationSchema.parse(progress);

  const byId = Object.fromEntries(progress.objectives.map((o) => [o.lessonId, o]));
  assert.equal(byId['l-101'].status, 'completed');
  assert.equal(byId['l-102'].status, 'in-progress');
  assert.equal(byId['l-103'].status, 'placement-exempt');
  assert.equal(byId['l-104'].status, 'available');
  assert.equal(byId['l-105'].status, 'locked');

  // Minimal provenance tracks session IDs without copying KeyStat/PairStat tables
  assert.deepEqual(byId['l-101'].contributingSessionIds, ['sess-1']);
  assert.equal(byId['l-103'].exemptionPolicy.policyVersion, COURSE_EXEMPTION_POLICY_VERSION);
  assert.equal(progress.completedLessonsCount, 1);
  assert.equal(progress.placementExemptionsCount, 1);
  assert.equal(progress.courseCompleted, false);

  // Path derivation produces valid coursePathResponseSchema with all 5 distinct states
  const path = buildEnrollmentPath({
    course: extendedCourse,
    version: { ...version, units: extendedCourse.units },
    enrollment,
    userSkillProfile: {
      keys: [
        { key: 'f', status: 'mastered', attempts: 40, accuracy: 99, avgMs: 200 },
        { key: 'j', status: 'mastered', attempts: 40, accuracy: 99, avgMs: 200 },
      ],
    },
    now: new Date('2026-12-01T10:30:00.000Z'),
  });
  coursePathResponseSchema.parse(path);
  const pathStatuses = path.units[0].lessons.map((l) => l.status);
  assert.deepEqual(pathStatuses, ['completed', 'in-progress', 'placement-exempt', 'available', 'locked']);
});

// ---------------------------------------------------------------------------
// 2. Weak, Unknown, and Stale Evidence Yields Actionable Reasons (SYS-59, 60)
// ---------------------------------------------------------------------------

test('weak, unknown, and stale evidence yields an explicit check or practice reason', () => {
  const now = new Date('2026-12-05T00:00:00.000Z');
  const staleDate = new Date(now.getTime() - DEFAULT_EVIDENCE_MAX_AGE_MS - 1000).toISOString();
  const freshDate = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();

  const lesson = {
    id: 'l-check',
    title: 'Home Row Drill',
    type: 'lesson',
    keysIntroduced: ['a', 's'],
    completionCriteria: { minAccuracy: 95, targetWpm: 40 },
  };

  // Unknown / missing evidence
  const unknown = assessLessonSkillEvidence(
    lesson,
    { keys: [{ key: 'a', status: 'locked', attempts: 0, accuracy: null }] },
    { now },
  );
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.qualified, false);
  assert.equal(unknown.reasonCode, 'MISSING_SKILL_EVIDENCE');
  assert.match(unknown.reason, /check or practice/i);
  assert.deepEqual(unknown.missingKeys, ['a', 's']);

  // Stale evidence (> maxEvidenceAgeMs)
  const stale = assessLessonSkillEvidence(
    lesson,
    {
      keys: [
        { key: 'a', status: 'mastered', attempts: 50, accuracy: 99, avgMs: 220, updatedAt: staleDate },
        { key: 's', status: 'mastered', attempts: 50, accuracy: 99, avgMs: 220, updatedAt: freshDate },
      ],
    },
    { now },
  );
  assert.equal(stale.status, 'stale');
  assert.equal(stale.qualified, false);
  assert.equal(stale.reasonCode, 'STALE_SKILL_EVIDENCE');
  assert.match(stale.reason, /stale/i);
  assert.deepEqual(stale.staleKeys, ['a']);

  // Weak evidence (accuracy below 95% or avgMs slower than 1.2 * 300ms = 360ms)
  const weak = assessLessonSkillEvidence(
    lesson,
    {
      keys: [
        { key: 'a', status: 'in_progress', attempts: 20, accuracy: 91, avgMs: 280, updatedAt: freshDate },
        { key: 's', status: 'in_progress', attempts: 20, accuracy: 98, avgMs: 420, updatedAt: freshDate },
      ],
    },
    { now },
  );
  assert.equal(weak.status, 'weak');
  assert.equal(weak.qualified, false);
  assert.equal(weak.reasonCode, 'WEAK_SKILL_EVIDENCE');
  assert.match(weak.reason, /Practice weak keys/i);
  assert.deepEqual(weak.weakKeys, ['a', 's']);

  // Qualified fresh evidence
  const qualified = assessLessonSkillEvidence(
    lesson,
    {
      keys: [
        { key: 'a', status: 'mastered', attempts: 50, accuracy: 98, avgMs: 240, updatedAt: freshDate },
        { key: 's', status: 'in_progress', attempts: 25, accuracy: 96, avgMs: 290, updatedAt: freshDate },
      ],
    },
    { now },
  );
  assert.equal(qualified.status, 'qualified');
  assert.equal(qualified.qualified, true);
  assert.equal(qualified.reasonCode, 'QUALIFIED_SKILL_EVIDENCE');
});

// ---------------------------------------------------------------------------
// 3. Explicit Auditable Exemption Policy & Checkpoint Boundary (SYS-60, SYS-64)
// ---------------------------------------------------------------------------

test('exemption policy is auditable and blocks checkpoints and stale/weak evidence', () => {
  const now = new Date('2026-12-05T00:00:00.000Z');
  const freshDate = new Date(now.getTime() - 1000).toISOString();
  const strongProfile = {
    keys: [
      { key: 'a', status: 'mastered', attempts: 40, accuracy: 99, avgMs: 200, updatedAt: freshDate },
      { key: 's', status: 'mastered', attempts: 40, accuracy: 99, avgMs: 200, updatedAt: freshDate },
    ],
  };

  const checkpoint = {
    id: 'l-cp',
    type: 'checkpoint',
    keysIntroduced: ['a', 's'],
  };
  const cpResult = evaluateAuditableExemption(checkpoint, strongProfile, { now });
  assert.equal(cpResult.exempt, false);
  assert.equal(cpResult.reasonCode, 'EXEMPTION_BLOCKED_CHECKPOINT');
  assert.equal(cpResult.exemptionPolicy, null);

  const regularLesson = {
    id: 'l-1',
    type: 'lesson',
    keysIntroduced: ['a', 's'],
  };
  const exemptResult = evaluateAuditableExemption(regularLesson, strongProfile, { now });
  assert.equal(exemptResult.exempt, true);
  assert.equal(exemptResult.status, 'placement-exempt');
  assert.equal(exemptResult.exemptionPolicy.policyVersion, COURSE_EXEMPTION_POLICY_VERSION);
  assert.equal(exemptResult.exemptionPolicy.reasonCode, 'EXEMPT_VERIFIED_EVIDENCE');
  assert.equal(exemptResult.exemptionPolicy.evaluatedAt, now.toISOString());

  // Placement module delegates cleanly
  const viaPlacement = evaluateLessonExemption(regularLesson, strongProfile, { now });
  assert.equal(viaPlacement.exempt, true);
  assert.equal(viaPlacement.exemptionPolicy.policyVersion, COURSE_EXEMPTION_POLICY_VERSION);
});

test('placement alone can never complete a lesson, checkpoint, or course', () => {
  const course = makeFoundationsCourse();
  const version = { id: course.versionId, courseId: course.id, title: course.title, units: course.units };

  // Placement attempt with 100% accuracy and 60 WPM cannot complete objective
  const placementEval = evaluateObjectiveCompletion(
    course.units[0].lessons[0],
    { metrics: { rawAccuracy: 100, netWpm: 60 } },
    null,
    { sessionId: 'sess-placement', mode: 'placement', now: new Date('2026-12-05T00:00:00.000Z') },
  );
  assert.equal(placementEval.completedNow, false);
  assert.equal(placementEval.status, 'in-progress');
  assert.equal(placementEval.reasonCode, 'PLACEMENT_CANNOT_COMPLETE_OBJECTIVE');

  // Even if all non-checkpoint lessons were exempt, course is NOT completed without checkpoint & verified completion
  assert.equal(
    isCourseCompleted([
      { type: 'lesson', status: 'placement-exempt' },
      { type: 'practice', status: 'placement-exempt' },
      { type: 'checkpoint', status: 'placement-exempt' },
    ]),
    false,
  );
  assert.equal(
    isCourseCompleted([
      { type: 'lesson', status: 'placement-exempt' },
      { type: 'practice', status: 'placement-exempt' },
      { type: 'checkpoint', status: 'completed' },
    ]),
    true,
  );

  // Course with all regular lessons exempted via placement remains incomplete until checkpoint passes
  const exemptProgress = evaluateCourseProgress({
    course,
    version,
    enrollment: {
      id: 'enr-exempt-only',
      completedLessonIds: [],
      placementExemptLessonIds: ['l-101', 'l-102', 'l-103', 'l-104'], // l-104 is checkpoint -> blocked!
    },
  });
  assert.equal(exemptProgress.courseCompleted, false);
  assert.equal(exemptProgress.placementExemptionsCount, 3);
  assert.equal(exemptProgress.checkpointCompletedCount, 0);
});

// ---------------------------------------------------------------------------
// 4. Alphabet Isolation: Shared Global Unlocks Never Widen Lesson Alphabets
// ---------------------------------------------------------------------------

test('shared global unlocks never widen a course lesson alphabet (SYS-61)', () => {
  const course = makeFoundationsCourse();
  const version = { units: course.units };

  // Lesson 1 introduces only ['f', 'j'] -> alphabet is strictly [' ', 'f', 'j']
  const l1Alphabet = resolveLessonAlphabet(course.units[0].lessons[0], version);
  assert.deepEqual(l1Alphabet, [' ', 'f', 'j']);

  // Lesson 2 introduces ['d', 'k'] + prior lesson 1 ['f', 'j'] -> no global keys like 'q', 'z', '[' leak in
  const l2Alphabet = resolveLessonAlphabet(course.units[0].lessons[1], version);
  assert.deepEqual(l2Alphabet, [' ', 'd', 'f', 'j', 'k']);
  assert.equal(l2Alphabet.includes('q'), false);
  assert.equal(l2Alphabet.includes('['), false);

  // Even when a learner has globally mastered all 26 letters and symbols, transferred lesson alphabet stays bounded
  const fullGlobalProfile = {
    keys: [...'abcdefghijklmnopqrstuvwxyz[]'].map((key) => ({
      key,
      status: 'mastered',
      attempts: 100,
      accuracy: 99,
      avgMs: 180,
    })),
  };
  const transferred = transferSkillToEnrollment({
    course,
    userSkillProfile: fullGlobalProfile,
    enrollment: { id: 'enr-alpha', status: 'active' },
  });
  assert.deepEqual(transferred.units[0].lessons[0].allowedAlphabet, [' ', 'f', 'j']);
});

// ---------------------------------------------------------------------------
// 5. Two Identical Profiles Share Skill Estimates & Retain Separate Progress
// ---------------------------------------------------------------------------

test('two courses share skill estimates while retaining separate enrollment progress and incomplete unrelated objectives', () => {
  const now = new Date('2026-12-05T00:00:00.000Z');
  const foundations = makeFoundationsCourse();
  const coding = makeCodingCourse();

  // Single user skill profile improved after completing Foundations Lesson 1 ('f', 'j')
  const sharedSkillProfile = {
    keys: [
      { key: 'f', status: 'mastered', attempts: 45, accuracy: 98, avgMs: 210, updatedAt: now.toISOString() },
      { key: 'j', status: 'mastered', attempts: 45, accuracy: 98, avgMs: 210, updatedAt: now.toISOString() },
      { key: '[', status: 'locked', attempts: 0, accuracy: null, avgMs: null },
      { key: ']', status: 'locked', attempts: 0, accuracy: null, avgMs: null },
    ],
  };

  // Enrollment 1 completed l-101 in Foundations
  const foundationsEnrollment = {
    id: 'enr-foundations',
    status: 'active',
    completedLessonIds: ['l-101'],
    placementExemptLessonIds: [],
  };

  // Enrollment 2 (new course: Coding) receives transferred shared profile without resetting skill or inheriting completion
  const codingTransferred = transferSkillToEnrollment({
    course: coding,
    userSkillProfile: sharedSkillProfile,
    enrollment: { id: 'enr-coding', status: 'active', completedLessonIds: [] },
    options: { now, targetWpm: 40 },
  });

  // Shared evidence qualifies lesson l-c101 ('f', 'j') for placement-exempt in Course 2,
  // WITHOUT auto-completing Course 2 or falsely completing unrelated bracket objective l-c102
  assert.equal(codingTransferred.completedLessonsCount, 0);
  assert.equal(codingTransferred.progressPercent, 0);
  assert.equal(codingTransferred.units[0].lessons[0].id, 'l-c101');
  assert.equal(codingTransferred.units[0].lessons[0].status, 'placement-exempt');

  const bracketLesson = codingTransferred.units[0].lessons[1];
  assert.equal(bracketLesson.id, 'l-c102');
  assert.equal(bracketLesson.status, 'available');
  assert.equal(bracketLesson.evidenceStatus, 'unknown');
  assert.equal(bracketLesson.reasonCode, 'MISSING_SKILL_EVIDENCE');

  // Checkpoint remains locked until prior lesson completes
  assert.equal(codingTransferred.units[0].lessons[2].status, 'locked');

  // Foundations progress remains independent of Coding progress
  const foundationsEval = evaluateCourseProgress({
    course: foundations,
    version: { id: foundations.versionId, courseId: foundations.id, title: foundations.title, units: foundations.units },
    enrollment: foundationsEnrollment,
    userSkillProfile: sharedSkillProfile,
    options: { now },
  });
  assert.equal(foundationsEval.completedLessonsCount, 1);
  assert.equal(foundationsEval.courseCompleted, false);
});

// ---------------------------------------------------------------------------
// 6. Session Provenance, Multi-Session Requirements, and Duplicate Reward Guard
// ---------------------------------------------------------------------------

test('session provenance enforces multi-session objectives and blocks duplicate rewards on retries or evidence reuse (SYS-61, SYS-64)', () => {
  const now = new Date('2026-12-05T01:00:00.000Z');
  const course = makeFoundationsCourse();
  const version = { id: course.versionId, courseId: course.id, title: course.title, units: course.units };

  const initialEnrollment = {
    id: 'enr-prov',
    courseId: course.id,
    courseVersionId: version.id,
    status: 'active',
    completedLessonIds: ['l-101'],
    inProgressLessonIds: [],
    placementExemptLessonIds: [],
    objectiveProgress: [],
  };

  // l-102 requires 2 passing sessions (minSessions: 2, minAccuracy: 95)
  const firstAttempt = evaluateCourseSessionEffect({
    course,
    version,
    enrollment: initialEnrollment,
    session: { id: 'sess-a', mode: 'lesson', lessonId: 'l-102' },
    score: { metrics: { rawAccuracy: 97, netWpm: 38 } },
    now,
  });

  assert.equal(firstAttempt.rewardEligible, true);
  assert.equal(firstAttempt.objectiveResult.completedNow, false);
  assert.equal(firstAttempt.objectiveResult.status, 'in-progress');
  assert.equal(firstAttempt.objectiveResult.reasonCode, 'MORE_SESSIONS_REQUIRED');
  assert.equal(firstAttempt.inProgressLessonIds.includes('l-102'), true);
  assert.equal(firstAttempt.completedLessonIds.includes('l-102'), false);

  // Replaying identical session ID 'sess-a' must block duplicate progress & duplicate reward!
  const retryEnrollment = {
    ...initialEnrollment,
    completedLessonIds: firstAttempt.completedLessonIds,
    inProgressLessonIds: firstAttempt.inProgressLessonIds,
    objectiveProgress: firstAttempt.objectiveProgress,
  };
  const retryAttempt = evaluateCourseSessionEffect({
    course,
    version,
    enrollment: retryEnrollment,
    session: { id: 'sess-a', mode: 'lesson', lessonId: 'l-102' },
    score: { metrics: { rawAccuracy: 97, netWpm: 38 } },
    now,
  });
  assert.equal(retryAttempt.alreadyRecorded, true);
  assert.equal(retryAttempt.duplicateRewardBlocked, true);
  assert.equal(retryAttempt.rewardEligible, false);
  assert.equal(retryAttempt.objectiveResult.reasonCode, 'SESSION_ALREADY_RECORDED');

  // Second distinct passing session 'sess-b' completes l-102
  const secondAttempt = evaluateCourseSessionEffect({
    course,
    version,
    enrollment: retryEnrollment,
    session: { id: 'sess-b', mode: 'lesson', lessonId: 'l-102' },
    score: { metrics: { rawAccuracy: 98, netWpm: 42 } },
    now,
  });
  assert.equal(secondAttempt.objectiveResult.completedNow, true);
  assert.equal(secondAttempt.objectiveResult.status, 'completed');
  assert.equal(secondAttempt.completedLessonIds.includes('l-102'), true);
  assert.equal(secondAttempt.inProgressLessonIds.includes('l-102'), false);

  // Reusing session 'sess-b' evidence on another course enrollment MUST NOT award a second reward
  const coding = makeCodingCourse();
  const codingVersion = { id: coding.versionId, courseId: coding.id, title: coding.title, units: coding.units };
  const transferredReuse = evaluateCourseSessionEffect({
    course: coding,
    version: codingVersion,
    enrollment: { id: 'enr-other-course', completedLessonIds: [], objectiveProgress: [] },
    session: { id: 'sess-b', mode: 'lesson', lessonId: 'l-c101', isTransferredEvidence: true },
    score: { metrics: { rawAccuracy: 98, netWpm: 46 } },
    rewardedSessionIds: ['sess-b'],
    now,
  });
  assert.equal(transferredReuse.duplicateRewardBlocked, true);
  assert.equal(transferredReuse.rewardEligible, false);
});

test('objectiveProvenanceSchema validates provenance records without KeyStat copies', () => {
  const valid = {
    lessonId: 'l-101',
    status: 'completed',
    contributingSessionIds: ['sess-1'],
    attempts: 2,
    passedSessions: 1,
    bestAccuracy: 97.5,
    bestNetWpm: 41.2,
    lastEvaluatedAt: '2026-12-05T01:00:00.000Z',
    exemptionPolicy: null,
  };
  assert.equal(objectiveProvenanceSchema.safeParse(valid).success, true);

  const invalid = { ...valid, status: 'auto-passed' };
  assert.equal(objectiveProvenanceSchema.safeParse(invalid).success, false);
});
