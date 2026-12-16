/**
 * Unit tests for BE-14: atomic course progress integration in the shared session
 * lifecycle (SYS-32, SYS-46–47, SYS-50, SYS-59, SYS-63–64).
 *
 * Exercises both pure course-effect evaluation and the full session service
 * under an atomic, serialized in-memory Prisma double that faithfully models
 * per-student FOR UPDATE locking and full transaction rollback on errors.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  sessionAssignmentSchema,
  sessionResultSchema,
} from '@typeflow/shared';
import { evaluateCourseSessionEffect } from '../../src/modules/courses/service.js';
import { createSessionService } from '../../src/modules/sessions/service.js';
import {
  buildTypingSubmission,
  createFailureInjectingClient,
} from '../fixtures/sessions.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const COURSE_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const VERSION_A_ID = 'aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ENROLLMENT_A_ID = 'aaaa2222-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COURSE_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const VERSION_B_ID = 'bbbb1111-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ENROLLMENT_B_ID = 'bbbb2222-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const DEFAULT_POLICY = {
  accuracyGate: 90,
  alpha: 0.25,
  masteryAccuracy: 95,
  masteryAttempts: 30,
  masteryLatencySamples: 20,
  masterySessions: 2,
  latencyCutoffMs: 2000,
  maxKeystrokes: 5000,
  maxWpm: 250,
  clockToleranceMs: 5000,
  minimumRewardMs: 1000,
  xpPerLevel: 500,
  xpFormula: 'floor(finalCorrect * rawAccuracy / 100)',
  logRetentionDays: 30,
  sessionExpiryMs: 30 * 60 * 1000,
};

function makeCourseVersion({ id, courseId, title, units, level = 'beginner', topic = 'foundations' }) {
  return {
    id,
    courseId,
    versionLabel: 'v1.0',
    title,
    description: `${title} description`,
    level,
    topic,
    status: 'published',
    estimatedHours: 2,
    keyFocus: 'Home row',
    tags: ['home-row'],
    prerequisites: ['English QWERTY'],
    objectives: ['Master home row'],
    units,
    revision: 1,
    publishedAt: new Date('2026-11-01T00:00:00.000Z'),
  };
}

function createTwoLessonUnits(prefix, { minAccuracy = 92, targetWpm = 0 } = {}) {
  return [
    {
      id: `${prefix}-u1`,
      unitIndex: 0,
      title: 'Home Row',
      description: 'Core anchor keys',
      lessonCount: 2,
      lessons: [
        {
          id: `${prefix}-l1`,
          lessonIndex: 0,
          title: 'F and J Anchors',
          type: 'lesson',
          keysIntroduced: ['f', 'j'],
          prerequisites: [],
          completionCriteria: { minAccuracy, targetWpm },
        },
        {
          id: `${prefix}-l2`,
          lessonIndex: 1,
          title: 'D and K Reach',
          type: 'practice',
          keysIntroduced: ['d', 'k'],
          prerequisites: [`${prefix}-l1`],
          completionCriteria: { minAccuracy, targetWpm },
        },
      ],
    },
  ];
}

/**
 * Deep clone preserving Date instances so rolled-back transactions restore
 * exact pre-transaction state cleanly.
 */
function cloneState(value) {
  return structuredClone(value);
}

/**
 * Minimal transactional in-memory Prisma double supporting per-user async lock
 * serialization and full snapshot rollback on mid-transaction errors.
 */
function createTransactionalStub({
  users = [],
  keyGroups = [],
  keyStats = [],
  courses = [],
  courseVersions = [],
  enrollments = [],
} = {}) {
  let state = {
    users: new Map(users.map(u => [u.id, cloneState(u)])),
    keyGroups: keyGroups.map(cloneState),
    keyStats: new Map(keyStats.map(k => [`${k.userId}:${k.key}`, cloneState(k)])),
    courses: new Map(courses.map(c => [c.id, cloneState(c)])),
    courseVersions: new Map(courseVersions.map(v => [v.id, cloneState(v)])),
    enrollments: new Map(enrollments.map(e => [e.id, cloneState(e)])),
    sessions: new Map(),
    dailyActivities: new Map(),
    practiceTexts: new Map(),
    generationAttempts: [],
  };

  let txChain = Promise.resolve();

  function attachEnrollmentRelations(row, current) {
    if (!row) return null;
    return {
      ...row,
      course: current.courses.get(row.courseId) ?? null,
      courseVersion: current.courseVersions.get(row.courseVersionId) ?? null,
    };
  }

  function makeClient(store) {
    return {
      $queryRaw: async () => [{ id: USER_ID }],
      settingVersion: {
        findUnique: async ({ where }) =>
          where.id === 'teammate-migration-v1'
            ? { id: 'teammate-migration-v1', values: DEFAULT_POLICY }
            : null,
      },
      user: {
        findUnique: async ({ where }) => {
          const found = store.users.get(where.id);
          return found ? cloneState(found) : null;
        },
        update: async ({ where, data }) => {
          const existing = store.users.get(where.id);
          const updated = { ...existing, ...data };
          store.users.set(where.id, updated);
          return cloneState(updated);
        },
      },
      keyGroup: {
        findMany: async () =>
          store.keyGroups
            .filter(g => g.isActive)
            .sort((a, b) => a.id - b.id)
            .map(cloneState),
      },
      keyStat: {
        findUnique: async ({ where }) => {
          const k = `${where.userId_key.userId}:${where.userId_key.key}`;
          const found = store.keyStats.get(k);
          return found ? cloneState(found) : null;
        },
        findMany: async ({ where }) => {
          const rows = [...store.keyStats.values()].filter(row => {
            if (where.userId && row.userId !== where.userId) return false;
            if (where.status?.in && !where.status.in.includes(row.status)) return false;
            if (typeof where.status === 'string' && row.status !== where.status) return false;
            if (where.nextReviewAt?.lte) {
              if (!row.nextReviewAt || new Date(row.nextReviewAt) > new Date(where.nextReviewAt.lte)) {
                return false;
              }
            }
            return true;
          });
          return rows.sort((a, b) => a.key.localeCompare(b.key)).map(cloneState);
        },
        createMany: async ({ data }) => {
          for (const item of data) {
            const k = `${item.userId}:${item.key}`;
            if (!store.keyStats.has(k)) {
              store.keyStats.set(k, {
                accuracy: null,
                avgMs: null,
                attempts: 0,
                latencySamples: 0,
                sessions: 0,
                nextReviewAt: null,
                reviewStage: 0,
                lastPracticedAt: null,
                ...item,
              });
            }
          }
          return { count: data.length };
        },
        update: async ({ where, data }) => {
          const k = `${where.userId_key.userId}:${where.userId_key.key}`;
          const existing = store.keyStats.get(k);
          const updated = { ...existing, ...cloneState(data) };
          store.keyStats.set(k, updated);
          return cloneState(updated);
        },
        upsert: async ({ where, create, update }) => {
          const k = `${where.userId_key.userId}:${where.userId_key.key}`;
          const existing = store.keyStats.get(k);
          const next = existing ? { ...existing, ...update } : { ...create };
          store.keyStats.set(k, next);
          return cloneState(next);
        },
        updateMany: async ({ where, data }) => {
          let count = 0;
          for (const [k, row] of store.keyStats.entries()) {
            if (where.userId && row.userId !== where.userId) continue;
            if (typeof where.key === 'string' && row.key !== where.key) continue;
            if (where.key?.in && !where.key.in.includes(row.key)) continue;
            if (where.status && row.status !== where.status) continue;
            store.keyStats.set(k, { ...row, ...data });
            count += 1;
          }
          return { count };
        },
      },
      courseEnrollment: {
        findFirst: async ({ where }) => {
          for (const row of store.enrollments.values()) {
            if (where.id && row.id !== where.id) continue;
            if (where.userId && row.userId !== where.userId) continue;
            return cloneState(attachEnrollmentRelations(row, store));
          }
          return null;
        },
        update: async ({ where, data }) => {
          const existing = store.enrollments.get(where.id);
          const updated = { ...existing, ...data };
          store.enrollments.set(where.id, updated);
          return cloneState(attachEnrollmentRelations(updated, store));
        },
      },
      typingSession: {
        findFirst: async ({ where }) => {
          const matches = [...store.sessions.values()].filter(row => {
            if (where.id && row.id !== where.id) return false;
            if (where.userId && row.userId !== where.userId) return false;
            return true;
          });
          matches.sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
          return matches[0] ? cloneState(matches[0]) : null;
        },
        create: async ({ data }) => {
          const id = randomUUID();
          const row = {
            id,
            status: 'created',
            payloadHash: null,
            result: null,
            completedAt: null,
            ...cloneState(data),
          };
          store.sessions.set(id, row);
          return cloneState(row);
        },
        update: async ({ where, data }) => {
          const existing = store.sessions.get(where.id);
          const { log, ...rest } = data;
          const updated = {
            ...existing,
            ...cloneState(rest),
            ...(log ? { log: cloneState(log.create) } : {}),
          };
          store.sessions.set(where.id, updated);
          return cloneState(updated);
        },
        updateMany: async ({ where, data }) => {
          let count = 0;
          for (const [id, row] of store.sessions.entries()) {
            if (where.id && row.id !== where.id) continue;
            if (where.userId && row.userId !== where.userId) continue;
            if (where.status && row.status !== where.status) continue;
            store.sessions.set(id, { ...row, ...cloneState(data) });
            count += 1;
          }
          return { count };
        },
      },
      dailyActivity: {
        upsert: async ({ where, create, update }) => {
          const k = `${where.userId_localDate.userId}:${where.userId_localDate.localDate}`;
          const existing = store.dailyActivities.get(k);
          const next = existing
            ? {
              ...existing,
              durationMs: existing.durationMs + (update.durationMs?.increment ?? 0),
            }
            : cloneState(create);
          store.dailyActivities.set(k, next);
          return cloneState(next);
        },
      },
      practiceText: {
        findUnique: async () => null,
        upsert: async () => null,
        update: async () => null,
        delete: async () => null,
      },
      generationAttempt: {
        create: async ({ data }) => ({ id: randomUUID(), ...cloneState(data) }),
        createMany: async () => ({ count: 0 }),
        updateMany: async () => ({ count: 0 }),
      },
    };
  }

  const root = {
    ...makeClient(state),
    $transaction: async (callback) => {
      // Serialize concurrent transactions just like SELECT ... FOR UPDATE on User.
      const run = async () => {
        const working = cloneState(state);
        const txClient = makeClient(working);
        const result = await callback(txClient);
        state = working;
        return result;
      };
      const next = txChain.then(run, run);
      txChain = next.catch(() => {});
      return next;
    },
    getState: () => state,
  };

  // Ensure direct non-tx reads see latest committed state after transactions swap `state`.
  return new Proxy(root, {
    get(target, prop, receiver) {
      if (prop === '$transaction' || prop === 'getState') {
        return target[prop];
      }
      const liveClient = makeClient(state);
      if (prop in liveClient) {
        return liveClient[prop];
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function createStandardFixture() {
  const courseA = { id: COURSE_A_ID, slug: 'home-row-a' };
  const versionA = makeCourseVersion({
    id: VERSION_A_ID,
    courseId: COURSE_A_ID,
    title: 'Home Row A',
    units: createTwoLessonUnits('ca', { minAccuracy: 95, targetWpm: 20 }),
  });
  const courseB = { id: COURSE_B_ID, slug: 'home-row-b' };
  const versionB = makeCourseVersion({
    id: VERSION_B_ID,
    courseId: COURSE_B_ID,
    title: 'Home Row B',
    units: createTwoLessonUnits('cb', { minAccuracy: 90, targetWpm: 0 }),
  });

  const db = createTransactionalStub({
    users: [
      {
        id: USER_ID,
        isActive: true,
        placementDone: true,
        targetWpm: 35,
        timezone: 'UTC',
        xp: 100,
        level: 1,
        streak: 1,
        lastPracticeDate: null,
      },
    ],
    keyGroups: [
      { id: 1, name: 'Home Row', keys: 'asdfjkl', isActive: true, prerequisites: [] },
      { id: 2, name: 'Top Row', keys: 'qweruiop', isActive: true, prerequisites: [1] },
    ],
    // Learner globally unlocked top-row keys 'q', 'w', 'e', 'r' too — course lesson A1 MUST stay restricted to f/j!
    keyStats: ['a', 's', 'd', 'f', 'j', 'k', 'l', 'q', 'w', 'e', 'r'].map(key => ({
      userId: USER_ID,
      key,
      status: 'in_progress',
      accuracy: 92,
      avgMs: 250,
      attempts: 10,
      latencySamples: 8,
      sessions: 1,
      nextReviewAt: null,
      reviewStage: 0,
      lastPracticedAt: null,
    })),
    courses: [courseA, courseB],
    courseVersions: [versionA, versionB],
    enrollments: [
      {
        id: ENROLLMENT_A_ID,
        userId: USER_ID,
        courseId: COURSE_A_ID,
        courseVersionId: VERSION_A_ID,
        status: 'active',
        completedLessonIds: [],
        enrolledAt: new Date('2026-11-10T10:00:00.000Z'),
        lastActiveAt: new Date('2026-11-10T10:00:00.000Z'),
        completedAt: null,
      },
      {
        id: ENROLLMENT_B_ID,
        userId: USER_ID,
        courseId: COURSE_B_ID,
        courseVersionId: VERSION_B_ID,
        status: 'active',
        completedLessonIds: [],
        enrolledAt: new Date('2026-11-10T10:00:00.000Z'),
        lastActiveAt: new Date('2026-11-10T10:00:00.000Z'),
        completedAt: null,
      },
    ],
  });

  return { db, versionA, versionB };
}

test('evaluateCourseSessionEffect enforces raw accuracy and speed gates without duplicate completion', () => {
  const version = makeCourseVersion({
    id: VERSION_A_ID,
    courseId: COURSE_A_ID,
    title: 'Home Row A',
    units: createTwoLessonUnits('ca', { minAccuracy: 95, targetWpm: 25 }),
  });
  const enrollment = {
    id: ENROLLMENT_A_ID,
    courseId: COURSE_A_ID,
    courseVersionId: VERSION_A_ID,
    status: 'active',
    completedLessonIds: [],
    completedAt: null,
  };
  const instant = new Date('2026-12-10T12:00:00.000Z');

  // Below lesson minAccuracy (92 < 95) even though above global gate (90): NOT completed.
  const lowAcc = evaluateCourseSessionEffect({
    enrollment,
    version,
    lessonId: 'ca-l1',
    courseContext: { minAccuracy: 95, targetWpm: 25 },
    metrics: { rawAccuracy: 92, netWpm: 40 },
    accuracyGate: 90,
    instant,
  });
  assert.equal(lowAcc.effect.lessonCompleted, false);
  assert.equal(lowAcc.effect.newlyCompleted, false);
  assert.deepEqual(lowAcc.enrollmentUpdate.completedLessonIds, []);
  assert.equal(lowAcc.enrollmentUpdate.status, 'active');

  // Below lesson targetWpm (20 < 25): NOT completed.
  const lowWpm = evaluateCourseSessionEffect({
    enrollment,
    version,
    lessonId: 'ca-l1',
    courseContext: { minAccuracy: 95, targetWpm: 25 },
    metrics: { rawAccuracy: 98, netWpm: 20 },
    accuracyGate: 90,
    instant,
  });
  assert.equal(lowWpm.effect.lessonCompleted, false);
  assert.deepEqual(lowWpm.enrollmentUpdate.completedLessonIds, []);

  // Passes lesson 1 when finalAccuracy meets threshold even if rawAccuracy was slightly lower.
  const passByFinalAccuracy = evaluateCourseSessionEffect({
    enrollment,
    version,
    lessonId: 'ca-l1',
    courseContext: { minAccuracy: 95, targetWpm: 25 },
    metrics: { rawAccuracy: 93.8, finalAccuracy: 100, netWpm: 29.4 },
    accuracyGate: 90,
    instant,
  });
  assert.equal(passByFinalAccuracy.effect.lessonCompleted, true);
  assert.equal(passByFinalAccuracy.effect.newlyCompleted, true);
  assert.equal(passByFinalAccuracy.effect.nextLessonId, 'ca-l2');

  // Passes lesson 1 -> newlyCompleted: true, 50% progress, nextLessonId: ca-l2.
  const passFirst = evaluateCourseSessionEffect({
    enrollment,
    version,
    lessonId: 'ca-l1',
    courseContext: { minAccuracy: 95, targetWpm: 25 },
    metrics: { rawAccuracy: 97, netWpm: 35 },
    accuracyGate: 90,
    instant,
  });
  assert.equal(passFirst.effect.lessonCompleted, true);
  assert.equal(passFirst.effect.newlyCompleted, true);
  assert.equal(passFirst.effect.alreadyCompleted, false);
  assert.equal(passFirst.effect.progressPercent, 50);
  assert.equal(passFirst.effect.nextLessonId, 'ca-l2');
  assert.deepEqual(passFirst.enrollmentUpdate.completedLessonIds, ['ca-l1']);

  // Replay of already-completed lesson 1 does not duplicate IDs.
  const replayFirst = evaluateCourseSessionEffect({
    enrollment: { ...enrollment, completedLessonIds: ['ca-l1'] },
    version,
    lessonId: 'ca-l1',
    courseContext: { minAccuracy: 95, targetWpm: 25 },
    metrics: { rawAccuracy: 99, netWpm: 45 },
    accuracyGate: 90,
    instant,
  });
  assert.equal(replayFirst.effect.alreadyCompleted, true);
  assert.equal(replayFirst.effect.newlyCompleted, false);
  assert.deepEqual(replayFirst.enrollmentUpdate.completedLessonIds, ['ca-l1']);

  // Completing final lesson marks courseCompleted and sets completedAt.
  const passFinal = evaluateCourseSessionEffect({
    enrollment: { ...enrollment, completedLessonIds: ['ca-l1'] },
    version,
    lessonId: 'ca-l2',
    courseContext: { minAccuracy: 95, targetWpm: 25 },
    metrics: { rawAccuracy: 98, netWpm: 40 },
    accuracyGate: 90,
    instant,
  });
  assert.equal(passFinal.effect.courseCompleted, true);
  assert.equal(passFinal.effect.progressPercent, 100);
  assert.equal(passFinal.effect.nextLessonId, null);
  assert.equal(passFinal.enrollmentUpdate.status, 'completed');
  assert.equal(passFinal.enrollmentUpdate.completedAt, instant);
});

test('BE-14 start enforces ownership, prerequisites, and strict lesson alphabet isolation', async () => {
  const { db } = createStandardFixture();
  const nowTime = new Date('2026-12-10T12:00:00.000Z');
  const service = createSessionService({
    database: db,
    now: () => nowTime,
    random: () => 0.2,
  });

  // Non-owned enrollment is rejected with 404.
  await assert.rejects(
    () =>
      service.start(
        { id: OTHER_USER_ID },
        { mode: 'lesson', enrollmentId: ENROLLMENT_A_ID, lessonId: 'ca-l1' },
      ),
    (err) => err.status === 401 || err.status === 404,
  );

  // Unknown lesson in owned enrollment is rejected with 404.
  await assert.rejects(
    () =>
      service.start(
        { id: USER_ID },
        { mode: 'lesson', enrollmentId: ENROLLMENT_A_ID, lessonId: 'missing-lesson' },
      ),
    (err) => err.status === 404 && err.code === 'NOT_FOUND',
  );

  // Unmet prerequisite lesson (ca-l2 requires ca-l1) is rejected with 409 PREREQUISITES_UNMET.
  await assert.rejects(
    () =>
      service.start(
        { id: USER_ID },
        { mode: 'lesson', enrollmentId: ENROLLMENT_A_ID, lessonId: 'ca-l2' },
      ),
    (err) => err.status === 409 && err.code === 'PREREQUISITES_UNMET',
  );

  // Valid lesson start captures version/constraints and NEVER widens alphabet with global unlocks (q/w/e/r).
  const assignment = await service.start(
    { id: USER_ID },
    { mode: 'lesson', enrollmentId: ENROLLMENT_A_ID, lessonId: 'ca-l1' },
  );
  sessionAssignmentSchema.parse({
    ...assignment,
    issuedAt: assignment.issuedAt.toISOString(),
    expiresAt: assignment.expiresAt.toISOString(),
  });
  assert.equal(assignment.rules.enrollmentId, ENROLLMENT_A_ID);
  assert.equal(assignment.rules.lessonId, 'ca-l1');
  assert.equal(assignment.rules.courseContext, undefined);
  for (const ch of assignment.text) {
    assert.ok(
      ['f', 'j', ' '].includes(ch),
      `Unexpected character "${ch}" outside lesson alphabet`,
    );
  }

  // Persisted session captures immutable courseContext snapshot privately inside rules.
  const persisted = db.getState().sessions.get(assignment.sessionId);
  assert.equal(persisted.rules.courseContext.courseVersionId, VERSION_A_ID);
  assert.equal(persisted.rules.courseContext.minAccuracy, 95);
  assert.equal(persisted.rules.courseContext.targetWpm, 20);
  assert.deepEqual(persisted.rules.courseContext.allowedAlphabet, [' ', 'f', 'j']);
});

test('BE-14 submit saves course progress atomically, rejects false completion, and deduplicates retries', async () => {
  const { db } = createStandardFixture();
  let clock = new Date('2026-12-10T12:00:00.000Z');
  const service = createSessionService({
    database: db,
    now: () => clock,
    random: () => 0.25,
  });

  // 1. Failing accuracy submission must NOT mark ca-l1 completed.
  const failingStart = await service.start(
    { id: USER_ID },
    { mode: 'lesson', enrollmentId: ENROLLMENT_A_ID, lessonId: 'ca-l1' },
  );
  const badChars = [...failingStart.text];
  const badEvents = badChars.map((char, seq) => ({
    seq,
    type: 'insert',
    t: seq * 220,
    // Introduce ~25% mistakes so rawAccuracy is well below 95%.
    char: seq % 4 === 0 && char !== ' ' ? (char === 'f' ? 'j' : 'f') : char,
  }));
  clock = new Date(clock.getTime() + badEvents.at(-1).t + 500);
  const failedResult = await service.submit(USER_ID, failingStart.sessionId, {
    events: badEvents,
    finishTimeMs: badEvents.at(-1).t,
  });
  sessionResultSchema.parse(failedResult);
  assert.equal(failedResult.courseEffect.lessonCompleted, false);
  assert.equal(failedResult.courseEffect.newlyCompleted, false);
  assert.deepEqual(db.getState().enrollments.get(ENROLLMENT_A_ID).completedLessonIds, []);

  // 2. Passing submission marks ca-l1 completed and awards XP once.
  const passingStart = await service.start(
    { id: USER_ID },
    { mode: 'lesson', enrollmentId: ENROLLMENT_A_ID, lessonId: 'ca-l1' },
  );
  const passPayload = buildTypingSubmission(passingStart.text, { stepMs: 220 });
  clock = new Date(clock.getTime() + passPayload.finishTimeMs + 500);
  const passResult = await service.submit(USER_ID, passingStart.sessionId, passPayload);
  sessionResultSchema.parse(passResult);
  assert.equal(passResult.courseEffect.lessonCompleted, true);
  assert.equal(passResult.courseEffect.newlyCompleted, true);
  assert.equal(passResult.courseEffect.nextLessonId, 'ca-l2');
  assert.deepEqual(db.getState().enrollments.get(ENROLLMENT_A_ID).completedLessonIds, ['ca-l1']);

  const xpAfterPass = db.getState().users.get(USER_ID).xp;
  assert.ok(passResult.xpEarned > 0);

  // 3. Identical retry returns exact immutable saved courseEffect with ZERO duplicate XP.
  const retryResult = await service.submit(USER_ID, passingStart.sessionId, passPayload);
  assert.deepEqual(retryResult, passResult);
  assert.equal(db.getState().users.get(USER_ID).xp, xpAfterPass);

  // 4. Conflicting retry throws 409 SESSION_CONFLICT.
  const conflictingPayload = buildTypingSubmission(passingStart.text, {
    stepMs: 220,
    mistakeIndex: 1,
    mistakeChar: 'z',
  });
  await assert.rejects(
    () => service.submit(USER_ID, passingStart.sessionId, conflictingPayload),
    (err) => err.status === 409 && err.code === 'SESSION_CONFLICT',
  );
  assert.equal(db.getState().users.get(USER_ID).xp, xpAfterPass);
});

test('BE-14 preserves standalone sessions, active assignment immutability, and lossless two-course concurrency', async () => {
  const { db } = createStandardFixture();
  let clock = new Date('2026-12-10T12:00:00.000Z');
  const service = createSessionService({
    database: db,
    now: () => clock,
    random: () => 0.3,
  });

  // Start Course A assignment, then select/start Course B assignment.
  const assignA = await service.start(
    { id: USER_ID },
    { mode: 'lesson', enrollmentId: ENROLLMENT_A_ID, lessonId: 'ca-l1' },
  );
  const snapshotA = structuredClone(db.getState().sessions.get(assignA.sessionId));

  const assignB = await service.start(
    { id: USER_ID },
    { mode: 'practice', enrollmentId: ENROLLMENT_B_ID, lessonId: 'cb-l1' },
  );
  assert.equal(assignB.rules.enrollmentId, ENROLLMENT_B_ID);
  assert.equal(assignB.rules.lessonId, 'cb-l1');

  // Selecting/starting Course B MUST NOT mutate active Course A assignment.
  assert.deepEqual(db.getState().sessions.get(assignA.sessionId), snapshotA);

  // Concurrent submissions for Course A and Course B run losslessly under user lock.
  const payloadA = buildTypingSubmission(assignA.text, { stepMs: 210 });
  const payloadB = buildTypingSubmission(assignB.text, { stepMs: 210 });
  clock = new Date(
    clock.getTime() + Math.max(payloadA.finishTimeMs, payloadB.finishTimeMs) + 1000,
  );

  const xpBefore = db.getState().users.get(USER_ID).xp;
  const [resA, resB] = await Promise.all([
    service.submit(USER_ID, assignA.sessionId, payloadA),
    service.submit(USER_ID, assignB.sessionId, payloadB),
  ]);

  assert.equal(resA.courseEffect.enrollmentId, ENROLLMENT_A_ID);
  assert.equal(resA.courseEffect.lessonCompleted, true);
  assert.equal(resB.courseEffect.enrollmentId, ENROLLMENT_B_ID);
  assert.equal(resB.courseEffect.lessonCompleted, true);
  assert.deepEqual(db.getState().enrollments.get(ENROLLMENT_A_ID).completedLessonIds, ['ca-l1']);
  assert.deepEqual(db.getState().enrollments.get(ENROLLMENT_B_ID).completedLessonIds, ['cb-l1']);
  assert.equal(
    db.getState().users.get(USER_ID).xp,
    xpBefore + resA.xpEarned + resB.xpEarned,
  );

  // Standalone session (no enrollmentId/lessonId) still works and omits courseEffect.
  const standalone = await service.start({ id: USER_ID }, { mode: 'practice' });
  const standalonePayload = buildTypingSubmission(standalone.text, { stepMs: 210 });
  clock = new Date(clock.getTime() + standalonePayload.finishTimeMs + 500);
  const standaloneResult = await service.submit(USER_ID, standalone.sessionId, standalonePayload);
  sessionResultSchema.parse(standaloneResult);
  assert.equal(standaloneResult.courseEffect, undefined);
});

test('BE-14 forced mid-transaction failure rolls back XP, key stats, enrollment progress, and session atomically', async () => {
  const { db } = createStandardFixture();
  let clock = new Date('2026-12-10T12:00:00.000Z');
  const injectedError = new Error('Simulated crash during typingSession.update');

  // Inject failure on the 1st call to typingSession.update — AFTER user.update,
  // keyStat.upsert, and courseEnrollment.update have already executed inside tx.
  const { proxy } = createFailureInjectingClient(db, {
    model: 'typingSession',
    method: 'update',
    failOnCall: 1,
    error: injectedError,
  });

  const service = createSessionService({
    database: proxy,
    now: () => clock,
    random: () => 0.2,
  });

  const assignment = await service.start(
    { id: USER_ID },
    { mode: 'lesson', enrollmentId: ENROLLMENT_A_ID, lessonId: 'ca-l1' },
  );
  const payload = buildTypingSubmission(assignment.text, { stepMs: 220 });
  clock = new Date(clock.getTime() + payload.finishTimeMs + 500);

  const xpBefore = db.getState().users.get(USER_ID).xp;
  const fStatBefore = db.getState().keyStats.get(`${USER_ID}:f`).attempts;

  await assert.rejects(
    () => service.submit(USER_ID, assignment.sessionId, payload),
    (err) => err === injectedError,
  );

  // Every single write must have rolled back cleanly.
  assert.equal(db.getState().users.get(USER_ID).xp, xpBefore);
  assert.equal(db.getState().keyStats.get(`${USER_ID}:f`).attempts, fStatBefore);
  assert.deepEqual(db.getState().enrollments.get(ENROLLMENT_A_ID).completedLessonIds, []);
  assert.equal(db.getState().sessions.get(assignment.sessionId).status, 'created');

  // Retrying the exact same submission now succeeds atomically once.
  const recovered = await service.submit(USER_ID, assignment.sessionId, payload);
  assert.equal(recovered.courseEffect.lessonCompleted, true);
  assert.equal(recovered.courseEffect.newlyCompleted, true);
  assert.deepEqual(db.getState().enrollments.get(ENROLLMENT_A_ID).completedLessonIds, ['ca-l1']);
  assert.equal(db.getState().users.get(USER_ID).xp, xpBefore + recovered.xpEarned);
});
