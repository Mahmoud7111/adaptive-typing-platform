/**
 * BE-08 PostgreSQL integration tests for user-level spaced reviews (SYS-21–23, SYS-61).
 *
 * Verifies against the guarded `typeflow_test` database:
 * - Due dates, overdue ordering, and `GET /api/v1/path` `reviewDue` flags & `REVIEW_DUE` recommendation.
 * - Full pass progression (`stage 0 -> 1 -> 2`) and identical network-retry idempotency
 *   (retrying the exact same submit payload never advances `reviewStage` twice).
 * - Insufficient coverage holding `reviewStage` and `nextReviewAt` unchanged.
 * - Failed review returning key to `in_progress` with reset schedule without relocking
 *   previously unlocked successor key groups.
 * - Shared user-level review state across compatible course-bound review and later courses
 *   (course review respects lesson alphabet and updates the single shared `KeyStat` schedule).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS } from '../../src/modules/adaptive/spacedReview.js';
import { createSessionService } from '../../src/modules/sessions/service.js';
import {
  buildTypingSubmission,
  withIsolatedDatabaseFixture,
} from '../fixtures/sessions.js';
import {
  buildFoundationalCourseUnits,
  createIsolatedCourseFixture,
} from '../fixtures/courses.js';

test('BE-08 spaced reviews: overdue ordering, retry idempotency, insufficient evidence, failure without relock, and shared course review state', async () =>
  withIsolatedDatabaseFixture('be08-reviews', async ({
    database,
    createUser,
    login,
    advance,
    now,
    prefix,
  }) => {
    const student = await createUser({ name: 'Spaced Review Learner' });
    const { agent, csrfToken } = await login(student);

    // Initialize key stats via GET /api/v1/path, mark placement done, then seed mastered home-row keys + unlocked group 2 ('g', 'h').
    await agent.get('/api/v1/path').expect(200);
    await database.user.update({
      where: { id: student.id },
      data: { placementDone: true },
    });
    const t0 = now();

    // Make 'd' overdue by 3 days, 'a' overdue by 1 day, 'f' due in the future (+2 days), and 'g' unlocked in_progress.
    await database.keyStat.update({
      where: { userId_key: { userId: student.id, key: 'd' } },
      data: {
        status: 'mastered',
        accuracy: 99,
        avgMs: 200,
        attempts: 35,
        latencySamples: 35,
        sessions: 3,
        reviewStage: 0,
        nextReviewAt: new Date(t0.getTime() - 3 * DAY_MS),
      },
    });
    await database.keyStat.update({
      where: { userId_key: { userId: student.id, key: 'a' } },
      data: {
        status: 'mastered',
        accuracy: 99,
        avgMs: 200,
        attempts: 35,
        latencySamples: 35,
        sessions: 3,
        reviewStage: 0,
        nextReviewAt: new Date(t0.getTime() - 1 * DAY_MS),
      },
    });
    await database.keyStat.update({
      where: { userId_key: { userId: student.id, key: 'f' } },
      data: {
        status: 'mastered',
        accuracy: 99,
        avgMs: 200,
        attempts: 35,
        latencySamples: 35,
        sessions: 3,
        reviewStage: 0,
        nextReviewAt: new Date(t0.getTime() + 2 * DAY_MS),
      },
    });
    await database.keyStat.updateMany({
      where: { userId: student.id, key: { in: ['g', 'h'] } },
      data: { status: 'in_progress' },
    });

    // 1. GET /api/v1/path reports reviewDue accurately (SYS-23) and orders most-overdue first.
    const pathRes = await agent.get('/api/v1/path').expect(200);
    const keyMap = new Map(pathRes.body.keys.map((k) => [k.key, k]));
    assert.equal(keyMap.get('d').reviewDue, true);
    assert.equal(keyMap.get('a').reviewDue, true);
    assert.equal(keyMap.get('f').reviewDue, false);
    assert.equal(keyMap.get('g').reviewDue, false);
    assert.equal(pathRes.body.recommendation.activity, 'review');
    assert.deepEqual(pathRes.body.recommendation.reasonParams.keys, ['d', 'a']);

    // 2. Start standalone review: captures overdue order ['d', 'a'], pass advances both to stage 1 (+3 days).
    const started = await agent
      .post('/api/v1/sessions')
      .set('X-CSRF-Token', csrfToken)
      .send({ mode: 'review' })
      .expect(201);
    assert.deepEqual(started.body.rules.reviewKeys, ['d', 'a']);

    const passPayload = buildTypingSubmission(started.body.text, { stepMs: 200 });
    advance(passPayload.finishTimeMs + 1000);
    const passTime = now();

    const submitted = await agent
      .post(`/api/v1/sessions/${started.body.sessionId}/submit`)
      .set('X-CSRF-Token', csrfToken)
      .send(passPayload)
      .expect(200);
    assert.equal(submitted.body.passed, true);

    const dAfterPass = await database.keyStat.findUnique({
      where: { userId_key: { userId: student.id, key: 'd' } },
    });
    assert.equal(dAfterPass.status, 'mastered');
    assert.equal(dAfterPass.reviewStage, 1);
    assert.equal(
      dAfterPass.nextReviewAt.getTime(),
      passTime.getTime() + 3 * DAY_MS,
    );

    // 3. Network retry of identical submit payload returns exact saved result and NEVER advances stage twice.
    advance(5 * 60 * 1000);
    const retryRes = await agent
      .post(`/api/v1/sessions/${started.body.sessionId}/submit`)
      .set('X-CSRF-Token', csrfToken)
      .send(passPayload)
      .expect(200);
    assert.deepEqual(retryRes.body, submitted.body);

    const dAfterRetry = await database.keyStat.findUnique({
      where: { userId_key: { userId: student.id, key: 'd' } },
    });
    assert.equal(dAfterRetry.reviewStage, 1, 'Identical retry must not double-advance stage');
    assert.equal(
      dAfterRetry.nextReviewAt.getTime(),
      dAfterPass.nextReviewAt.getTime(),
    );

    // 4. Failed assessable review returns 'a' to in_progress with reset schedule and NEVER relocks group 2 ('g', 'h').
    await database.keyStat.update({
      where: { userId_key: { userId: student.id, key: 'a' } },
      data: { nextReviewAt: new Date(now().getTime() - 1000) },
    });
    const failStart = await agent
      .post('/api/v1/sessions')
      .set('X-CSRF-Token', csrfToken)
      .send({ mode: 'review' })
      .expect(201);
    assert.deepEqual(failStart.body.rules.reviewKeys, ['a']);

    const failPayload = buildTypingSubmission(failStart.body.text, {
      stepMs: 200,
      mistakeIndex: 2,
      mistakeChar: 'z',
    });
    advance(failPayload.finishTimeMs + 1000);
    const failRes = await agent
      .post(`/api/v1/sessions/${failStart.body.sessionId}/submit`)
      .set('X-CSRF-Token', csrfToken)
      .send(failPayload)
      .expect(200);
    assert.equal(failRes.body.passed, false);

    const aAfterFail = await database.keyStat.findUnique({
      where: { userId_key: { userId: student.id, key: 'a' } },
    });
    assert.equal(aAfterFail.status, 'in_progress');
    assert.equal(aAfterFail.reviewStage, 0);
    assert.equal(aAfterFail.nextReviewAt, null);

    const group2AfterFail = await database.keyStat.findMany({
      where: { userId: student.id, key: { in: ['g', 'h'] } },
      orderBy: { key: 'asc' },
    });
    assert.deepEqual(
      group2AfterFail.map((row) => row.status),
      ['in_progress', 'in_progress'],
      'Previously unlocked successor groups must never be relocked on review failure',
    );

    // 5. Compatible course-bound review respects course alphabet and shares user-level KeyStat schedule (SYS-61).
    const units = buildFoundationalCourseUnits(prefix);
    const { course, version, cleanup: cleanupCourse } = await createIsolatedCourseFixture(
      database,
      {
        slugSuffix: `${prefix}-review-course`,
        title: 'Review Transfer Course',
        units,
      },
    );
    const enrollment = await database.courseEnrollment.create({
      data: {
        userId: student.id,
        courseId: course.id,
        courseVersionId: version.id,
        status: 'in_progress',
        completedLessonIds: [],
      },
    });
    const lesson1Id = units[0].lessons[0].id; // keysIntroduced: ['f', 'j']

    try {
      // Make both 'd' (outside lesson 1 alphabet) and 'f' (inside lesson 1 alphabet) due now.
      const dueTime = new Date(now().getTime() - 1000);
      await database.keyStat.updateMany({
        where: { userId: student.id, key: { in: ['d', 'f'] } },
        data: { status: 'mastered', reviewStage: 1, nextReviewAt: dueTime },
      });

      // Course-bound review on lesson 1 ('f', 'j') must ONLY include 'f', never widening to 'd'.
      const courseReviewStart = await agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', csrfToken)
        .send({ mode: 'review', enrollmentId: enrollment.id, lessonId: lesson1Id })
        .expect(201);
      assert.deepEqual(courseReviewStart.body.rules.reviewKeys, ['f']);

      const courseReviewPayload = buildTypingSubmission(courseReviewStart.body.text, {
        stepMs: 200,
      });
      advance(courseReviewPayload.finishTimeMs + 1000);
      const courseReviewDoneTime = now();

      const courseReviewRes = await agent
        .post(`/api/v1/sessions/${courseReviewStart.body.sessionId}/submit`)
        .set('X-CSRF-Token', csrfToken)
        .send(courseReviewPayload)
        .expect(200);
      assert.equal(courseReviewRes.body.passed, true);

      // Shared user-level KeyStat for 'f' advanced to stage 2 (+7 days); standalone /path reflects it immediately.
      const fAfterCourseReview = await database.keyStat.findUnique({
        where: { userId_key: { userId: student.id, key: 'f' } },
      });
      assert.equal(fAfterCourseReview.reviewStage, 2);
      assert.equal(
        fAfterCourseReview.nextReviewAt.getTime(),
        courseReviewDoneTime.getTime() + 7 * DAY_MS,
      );

      // Re-attempting course-bound review on lesson 1 now returns 409 NO_REVIEWS_DUE while standalone still sees 'd'.
      await agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', csrfToken)
        .send({ mode: 'review', enrollmentId: enrollment.id, lessonId: lesson1Id })
        .expect(409);

      const standalonePath = await agent.get('/api/v1/path').expect(200);
      assert.deepEqual(standalonePath.body.recommendation.reasonParams.keys, ['d']);

      // 6. Insufficient coverage in a review session holds stage 2 and nextReviewAt unchanged.
      const heldDueTime = new Date(now().getTime() - 1000);
      await database.keyStat.update({
        where: { userId_key: { userId: student.id, key: 'f' } },
        data: { reviewStage: 2, nextReviewAt: heldDueTime },
      });
      const settings = await database.settingVersion.findFirst({
        orderBy: { createdAt: 'desc' },
      });
      const shortSession = await database.typingSession.create({
        data: {
          userId: student.id,
          mode: 'review',
          text: 'fghjk', // only 1 attempt of 'f' (< 5 attempts and < 3 latency samples)
          rules: {
            ...settings.values,
            scoringVersion: 'srs-v1.3',
            targetWpm: student.targetWpm,
            timezone: student.timezone,
            reviewKeys: ['f'],
          },
          settingsId: settings.id,
          startedAt: now(),
          expiresAt: new Date(now().getTime() + 60_000),
        },
      });
      const shortPayload = buildTypingSubmission('fghjk', { stepMs: 400 });
      advance(shortPayload.finishTimeMs + 1000);
      const sessionService = createSessionService({ database, now });
      await sessionService.submit(student.id, shortSession.id, shortPayload);

      const fAfterInsufficient = await database.keyStat.findUnique({
        where: { userId_key: { userId: student.id, key: 'f' } },
      });
      assert.equal(fAfterInsufficient.status, 'mastered');
      assert.equal(fAfterInsufficient.reviewStage, 2);
      assert.equal(fAfterInsufficient.nextReviewAt.getTime(), heldDueTime.getTime());
    } finally {
      await cleanupCourse();
    }
  }));
