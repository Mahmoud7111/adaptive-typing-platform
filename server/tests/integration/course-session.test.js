/**
 * PostgreSQL integration tests for BE-14: atomic course progress persistence
 * integrated into the existing session lifecycle (SYS-32, SYS-46–47, SYS-50,
 * SYS-59, SYS-63–64).
 *
 * Auto-discovered by `scripts/database.js` against the guarded `typeflow_test`
 * database. Verifies ownership, prerequisite gates, alphabet isolation,
 * idempotent retries, conflicting retries, lossless concurrent two-course
 * submissions, forced mid-transaction rollback, standalone session safety,
 * and unified progress composition with shared key evidence and enrollments.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  myEnrollmentsResponseSchema,
  ownedEnrollmentPathResponseSchema,
  progressResponseSchema,
  sessionAssignmentSchema,
  sessionResultSchema,
} from '@typeflow/shared';
import { createSessionService } from '../../src/modules/sessions/service.js';
import {
  buildTypingSubmission,
  createFailureInjectingClient,
  withIsolatedDatabaseFixture,
} from '../fixtures/sessions.js';
import { createIsolatedCourseFixture } from '../fixtures/courses.js';

function buildPrerequisiteCourseUnits(prefix, { minAccuracy = 95, targetWpm = 0 } = {}) {
  return [
    {
      id: `${prefix}-u1`,
      unitIndex: 0,
      title: 'Home Row Foundations',
      description: 'Ordered lessons with explicit prerequisite enforcement.',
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

test('BE-14 course session start/submit updates progress atomically and preserves retries and conflicts', async () => {
  await withIsolatedDatabaseFixture('be14-lifecycle', async ({
    database,
    createUser,
    login,
    advance,
  }) => {
    const student = await createUser({ name: 'Course Learner' });
    const otherStudent = await createUser({ name: 'Other Learner' });
    const { agent, csrfToken } = await login(student);
    const otherSession = await login(otherStudent);

    const courseFixture = await createIsolatedCourseFixture(database, {
      slugSuffix: `be14-a-${student.id.slice(0, 8)}`,
      title: 'BE-14 Course A',
      units: buildPrerequisiteCourseUnits('be14a', { minAccuracy: 95, targetWpm: 0 }),
    });

    try {
      const enrollRes = await agent
        .post(`/api/v1/courses/${courseFixture.course.id}/enrollments`)
        .set('X-CSRF-Token', csrfToken)
        .send({ courseId: courseFixture.course.id })
        .expect(201);
      const enrollmentId = enrollRes.body.enrollment.id;

      // Another student cannot start a session against someone else's enrollment.
      await otherSession.agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', otherSession.csrfToken)
        .send({ mode: 'lesson', enrollmentId, lessonId: 'be14a-l1' })
        .expect(404);

      // Unmet prerequisite lesson (l2 requires l1) is rejected before session creation.
      const blockedStart = await agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', csrfToken)
        .send({ mode: 'lesson', enrollmentId, lessonId: 'be14a-l2' })
        .expect(409);
      assert.equal(blockedStart.body.error.code, 'PREREQUISITES_UNMET');

      // Start lesson 1 with owned enrollment; verify strict alphabet isolation (only f, j, space).
      const startRes = await agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', csrfToken)
        .send({ mode: 'lesson', enrollmentId, lessonId: 'be14a-l1' })
        .expect(201);
      sessionAssignmentSchema.parse(startRes.body);
      assert.equal(startRes.body.rules.enrollmentId, enrollmentId);
      assert.equal(startRes.body.rules.lessonId, 'be14a-l1');
      for (const ch of startRes.body.text) {
        assert.ok(['f', 'j', ' '].includes(ch), `Unexpected char "${ch}" in lesson text`);
      }

      // 1. Failing raw-accuracy submission MUST NOT falsely mark lesson 1 completed.
      const failStart = await agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', csrfToken)
        .send({ mode: 'lesson', enrollmentId, lessonId: 'be14a-l1' })
        .expect(201);
      const badEvents = [...failStart.body.text].map((char, seq) => ({
        seq,
        type: 'insert',
        t: seq * 220,
        char: seq % 4 === 0 && char !== ' ' ? (char === 'f' ? 'j' : 'f') : char,
      }));
      advance(badEvents.at(-1).t + 1000);
      const failSubmit = await agent
        .post(`/api/v1/sessions/${failStart.body.sessionId}/submit`)
        .set('X-CSRF-Token', csrfToken)
        .send({ events: badEvents, finishTimeMs: badEvents.at(-1).t })
        .expect(200);
      sessionResultSchema.parse(failSubmit.body);
      assert.equal(failSubmit.body.courseEffect.lessonCompleted, false);
      assert.equal(failSubmit.body.courseEffect.newlyCompleted, false);

      // 2. Passing submission marks lesson 1 completed atomically and awards XP once.
      const passPayload = buildTypingSubmission(startRes.body.text, { stepMs: 220 });
      advance(passPayload.finishTimeMs + 1000);
      const passSubmit = await agent
        .post(`/api/v1/sessions/${startRes.body.sessionId}/submit`)
        .set('X-CSRF-Token', csrfToken)
        .send(passPayload)
        .expect(200);
      sessionResultSchema.parse(passSubmit.body);
      assert.equal(passSubmit.body.courseEffect.lessonCompleted, true);
      assert.equal(passSubmit.body.courseEffect.newlyCompleted, true);
      assert.equal(passSubmit.body.courseEffect.nextLessonId, 'be14a-l2');

      const userAfterPass = await database.user.findUnique({ where: { id: student.id } });
      assert.ok(userAfterPass.xp > 0);

      // 3. Identical retry returns exact immutable saved courseEffect with zero duplicate XP.
      const retrySubmit = await agent
        .post(`/api/v1/sessions/${startRes.body.sessionId}/submit`)
        .set('X-CSRF-Token', csrfToken)
        .send(passPayload)
        .expect(200);
      assert.deepEqual(retrySubmit.body, passSubmit.body);
      const userAfterRetry = await database.user.findUnique({ where: { id: student.id } });
      assert.equal(userAfterRetry.xp, userAfterPass.xp);

      // 4. Conflicting retry is rejected with 409 SESSION_CONFLICT.
      const conflictPayload = buildTypingSubmission(startRes.body.text, {
        stepMs: 220,
        mistakeIndex: 1,
        mistakeChar: 'z',
      });
      const conflictRes = await agent
        .post(`/api/v1/sessions/${startRes.body.sessionId}/submit`)
        .set('X-CSRF-Token', csrfToken)
        .send(conflictPayload)
        .expect(409);
      assert.equal(conflictRes.body.error.code, 'SESSION_CONFLICT');

      // 5. Owned course path reflects lesson 1 completed and unlocks lesson 2.
      const pathRes = await agent
        .get(`/api/v1/enrollments/${enrollmentId}/path`)
        .expect(200);
      ownedEnrollmentPathResponseSchema.parse(pathRes.body);
      assert.equal(pathRes.body.enrollment.completedLessonsCount, 1);
      assert.equal(pathRes.body.path.nextAction.lessonId, 'be14a-l2');

      // 6. Completing final lesson marks enrollment completed.
      const l2Start = await agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', csrfToken)
        .send({ mode: 'practice', enrollmentId, lessonId: 'be14a-l2' })
        .expect(201);
      const l2Payload = buildTypingSubmission(l2Start.body.text, { stepMs: 220 });
      advance(l2Payload.finishTimeMs + 1000);
      const l2Submit = await agent
        .post(`/api/v1/sessions/${l2Start.body.sessionId}/submit`)
        .set('X-CSRF-Token', csrfToken)
        .send(l2Payload)
        .expect(200);
      assert.equal(l2Submit.body.courseEffect.courseCompleted, true);
      assert.equal(l2Submit.body.courseEffect.progressPercent, 100);

      const finalEnrollment = await database.courseEnrollment.findUnique({
        where: { id: enrollmentId },
      });
      assert.equal(finalEnrollment.status, 'completed');
      assert.ok(finalEnrollment.completedAt instanceof Date);

      // 7. Unified progress returns sessions, shared keys and owned enrollment progress together.
      const progressRes = await agent.get('/api/v1/progress').expect(200);
      const progress = progressResponseSchema.parse(progressRes.body);
      const enrollmentsRes = await agent.get('/api/v1/users/me/enrollments').expect(200);
      const { enrollments } = myEnrollmentsResponseSchema.parse(enrollmentsRes.body);
      assert.deepEqual(progress.enrollments, enrollments);
      assert.equal(progress.enrollments.length, 1);
      assert.equal(progress.enrollments[0].status, 'completed');
      assert.equal(progress.enrollments[0].progressPercent, 100);
      assert.equal(progress.enrollments[0].completedLessonsCount, 2);
      assert.equal(progress.enrollments[0].totalLessonsCount, 2);
      assert.ok(progress.sessions.length >= 2);
      assert.ok(progress.keys.length > 0);

      // Key evidence is the same single shared profile returned by GET /path.
      const sharedPathRes = await agent.get('/api/v1/path').expect(200);
      assert.deepEqual(progress.keys, sharedPathRes.body.keys);

      // Another student's unified progress contains none of this learner's data.
      const otherProgressRes = await otherSession.agent.get('/api/v1/progress').expect(200);
      const otherProgress = progressResponseSchema.parse(otherProgressRes.body);
      assert.equal(otherProgress.sessions.length, 0);
      assert.equal(otherProgress.enrollments.length, 0);
    } finally {
      await courseFixture.cleanup();
    }
  });
});

test('BE-14 concurrent two-course submissions, active assignment isolation, and forced mid-transaction rollback', async () => {
  await withIsolatedDatabaseFixture('be14-concurrency', async ({
    database,
    createUser,
    login,
    advance,
    now,
  }) => {
    const student = await createUser({ name: 'Concurrent Learner' });
    const { agent, csrfToken } = await login(student);

    const courseA = await createIsolatedCourseFixture(database, {
      slugSuffix: `be14-ca-${student.id.slice(0, 8)}`,
      title: 'BE-14 Concurrent Course A',
      units: buildPrerequisiteCourseUnits('concA', { minAccuracy: 90 }),
    });
    const courseB = await createIsolatedCourseFixture(database, {
      slugSuffix: `be14-cb-${student.id.slice(0, 8)}`,
      title: 'BE-14 Concurrent Course B',
      units: buildPrerequisiteCourseUnits('concB', { minAccuracy: 90 }),
    });

    try {
      const enrollA = await agent
        .post(`/api/v1/courses/${courseA.course.id}/enrollments`)
        .set('X-CSRF-Token', csrfToken)
        .send({ courseId: courseA.course.id })
        .expect(201);
      const enrollB = await agent
        .post(`/api/v1/courses/${courseB.course.id}/enrollments`)
        .set('X-CSRF-Token', csrfToken)
        .send({ courseId: courseB.course.id })
        .expect(201);
      const enrollmentAId = enrollA.body.enrollment.id;
      const enrollmentBId = enrollB.body.enrollment.id;

      // Start Course A, snapshot its row, then start Course B — Course A must remain immutable.
      const startA = await agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', csrfToken)
        .send({ mode: 'lesson', enrollmentId: enrollmentAId, lessonId: 'concA-l1' })
        .expect(201);
      const rowABefore = await database.typingSession.findUnique({
        where: { id: startA.body.sessionId },
      });

      const startB = await agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', csrfToken)
        .send({ mode: 'lesson', enrollmentId: enrollmentBId, lessonId: 'concB-l1' })
        .expect(201);
      const rowAAfter = await database.typingSession.findUnique({
        where: { id: startA.body.sessionId },
      });
      assert.deepEqual(rowAAfter.rules, rowABefore.rules);
      assert.equal(rowAAfter.text, rowABefore.text);
      assert.equal(rowAAfter.status, 'created');

      // Submit Course A and Course B concurrently under PostgreSQL FOR UPDATE lock.
      const payloadA = buildTypingSubmission(startA.body.text, { stepMs: 210 });
      const payloadB = buildTypingSubmission(startB.body.text, { stepMs: 210 });
      advance(Math.max(payloadA.finishTimeMs, payloadB.finishTimeMs) + 1500);

      const xpStart = (await database.user.findUnique({ where: { id: student.id } })).xp;
      const [subA, subB] = await Promise.all([
        agent
          .post(`/api/v1/sessions/${startA.body.sessionId}/submit`)
          .set('X-CSRF-Token', csrfToken)
          .send(payloadA)
          .expect(200),
        agent
          .post(`/api/v1/sessions/${startB.body.sessionId}/submit`)
          .set('X-CSRF-Token', csrfToken)
          .send(payloadB)
          .expect(200),
      ]);

      assert.equal(subA.body.courseEffect.lessonCompleted, true);
      assert.equal(subB.body.courseEffect.lessonCompleted, true);
      const freshA = await database.courseEnrollment.findUnique({ where: { id: enrollmentAId } });
      const freshB = await database.courseEnrollment.findUnique({ where: { id: enrollmentBId } });
      assert.deepEqual(freshA.completedLessonIds, ['concA-l1']);
      assert.deepEqual(freshB.completedLessonIds, ['concB-l1']);

      const xpAfterConcurrent = (await database.user.findUnique({ where: { id: student.id } })).xp;
      assert.equal(xpAfterConcurrent, xpStart + subA.body.xpEarned + subB.body.xpEarned);

      // Forced mid-transaction failure on lesson 2 must roll back ALL writes cleanly.
      const injectedError = new Error('Simulated mid-transaction crash in BE-14 integration test');
      const { proxy } = createFailureInjectingClient(database, {
        model: 'typingSession',
        method: 'update',
        failOnCall: 1,
        error: injectedError,
      });
      const failingService = createSessionService({
        database: proxy,
        now,
        random: () => 0.2,
      });

      const startA2 = await failingService.start(
        { id: student.id },
        { mode: 'practice', enrollmentId: enrollmentAId, lessonId: 'concA-l2' },
      );
      const payloadA2 = buildTypingSubmission(startA2.text, { stepMs: 210 });
      advance(payloadA2.finishTimeMs + 1000);

      await assert.rejects(
        () => failingService.submit(student.id, startA2.sessionId, payloadA2),
        (err) => err === injectedError,
      );

      // Verify full PostgreSQL rollback: XP, enrollment progress, and session status unchanged.
      const rolledBackUser = await database.user.findUnique({ where: { id: student.id } });
      const rolledBackEnrollment = await database.courseEnrollment.findUnique({
        where: { id: enrollmentAId },
      });
      const rolledBackSession = await database.typingSession.findUnique({
        where: { id: startA2.sessionId },
      });
      assert.equal(rolledBackUser.xp, xpAfterConcurrent);
      assert.deepEqual(rolledBackEnrollment.completedLessonIds, ['concA-l1']);
      assert.equal(rolledBackSession.status, 'created');

      // Retrying after the transient failure succeeds cleanly once.
      const recovered = await failingService.submit(student.id, startA2.sessionId, payloadA2);
      assert.equal(recovered.courseEffect.courseCompleted, true);
      const finalEnrollment = await database.courseEnrollment.findUnique({
        where: { id: enrollmentAId },
      });
      assert.deepEqual(finalEnrollment.completedLessonIds, ['concA-l1', 'concA-l2']);

      // Standalone session without course context still succeeds cleanly without courseEffect.
      const standaloneStart = await agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', csrfToken)
        .send({ mode: 'practice' })
        .expect(201);
      const standalonePayload = buildTypingSubmission(standaloneStart.body.text, { stepMs: 210 });
      advance(standalonePayload.finishTimeMs + 1000);
      const standaloneSubmit = await agent
        .post(`/api/v1/sessions/${standaloneStart.body.sessionId}/submit`)
        .set('X-CSRF-Token', csrfToken)
        .send(standalonePayload)
        .expect(200);
      sessionResultSchema.parse(standaloneSubmit.body);
      assert.equal(standaloneSubmit.body.courseEffect, undefined);
    } finally {
      await courseA.cleanup();
      await courseB.cleanup();
    }
  });
});
