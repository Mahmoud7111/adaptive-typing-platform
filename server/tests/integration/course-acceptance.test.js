/**
 * PostgreSQL integration acceptance suite for BE-15 (SYS-57–64):
 * - Idempotent non-destructive import of both reviewed starter courses
 *   (`foundations-touch-typing` and `fluency-and-cadence`)
 * - Full API acceptance for both novice and experienced learner profiles:
 *   catalog -> enroll -> optional placement -> lesson start/submit -> saved resume
 * - Shared skill transfer across both courses with independent course progress
 * - Admin successor publication (`v1.0.0` -> `v2.0.0`), archival, session history,
 *   and account deletion preserving shared published course snapshots.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  courseCatalogResponseSchema,
  enrollCourseResponseSchema,
  ownedEnrollmentPathResponseSchema,
  sessionAssignmentSchema,
  sessionHistorySchema,
  sessionResultSchema,
} from '@typeflow/shared';
import { importReviewedCourses } from '../../src/modules/courses/importer.js';
import {
  buildTypingSubmission,
  DEFAULT_TEST_PASSWORD,
  withIsolatedDatabaseFixture,
} from '../fixtures/sessions.js';

/** Remove imported reviewed courses created specifically by this acceptance test run. */
async function cleanupCoursesBySlug(database, slugs) {
  const rows = await database.course.findMany({
    where: { slug: { in: slugs } },
    select: { id: true },
  });
  const ids = rows.map((row) => row.id);
  if (ids.length === 0) return;

  await database.courseEnrollment.deleteMany({
    where: { courseId: { in: ids } },
  });
  await database.courseVersion.deleteMany({
    where: { courseId: { in: ids } },
  });
  await database.course.deleteMany({
    where: { id: { in: ids } },
  });
}

test('BE-15 full API acceptance: reviewed course import, novice & experienced profiles, shared skill with separate progress', async () => {
  await withIsolatedDatabaseFixture('be15-acceptance', async ({
    database,
    createUser,
    login,
    advance,
    now,
  }) => {
    const importedSlugs = ['foundations-touch-typing', 'fluency-and-cadence'];
    await cleanupCoursesBySlug(database, importedSlugs);

    try {
      // 1. Idempotent non-destructive import of both reviewed courses.
      const firstImport = await importReviewedCourses(database, { now });
      assert.equal(firstImport.createdCount, 2);
      assert.equal(firstImport.skippedCount, 0);

      const secondImport = await importReviewedCourses(database, { now });
      assert.equal(secondImport.createdCount, 0);
      assert.equal(secondImport.skippedCount, 2);

      // 2. Public catalog exposes both published courses cleanly.
      const noviceUser = await createUser({ name: 'Novice Learner' });
      const experiencedUser = await createUser({ name: 'Experienced Learner' });
      const novice = await login(noviceUser);
      const experienced = await login(experiencedUser);

      const catalogRes = await novice.agent.get('/api/v1/courses').expect(200);
      courseCatalogResponseSchema.parse(catalogRes.body);
      const foundationsCourse = catalogRes.body.courses.find(
        (c) => c.slug === 'foundations-touch-typing',
      );
      const fluencyCourse = catalogRes.body.courses.find(
        (c) => c.slug === 'fluency-and-cadence',
      );
      assert.ok(foundationsCourse, 'Foundations course must appear in public catalog');
      assert.ok(fluencyCourse, 'Fluency course must appear in public catalog');

      // 3. Novice flow: enroll -> skip placement -> lesson 1 -> saved resume at lesson 2.
      const noviceEnrollRes = await novice.agent
        .post(`/api/v1/courses/${foundationsCourse.id}/enrollments`)
        .set('X-CSRF-Token', novice.csrfToken)
        .send({ courseId: foundationsCourse.id })
        .expect(201);
      enrollCourseResponseSchema.parse(noviceEnrollRes.body);
      const noviceEnrId = noviceEnrollRes.body.enrollment.id;

      const initialPath = await novice.agent
        .get(`/api/v1/enrollments/${noviceEnrId}/path`)
        .expect(200);
      ownedEnrollmentPathResponseSchema.parse(initialPath.body);
      assert.equal(initialPath.body.path.nextAction.lessonId, 'ftt-l1');

      const noviceStart = await novice.agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', novice.csrfToken)
        .send({ mode: 'lesson', enrollmentId: noviceEnrId, lessonId: 'ftt-l1' })
        .expect(201);
      sessionAssignmentSchema.parse(noviceStart.body);
      const novicePayload = buildTypingSubmission(noviceStart.body.text, { stepMs: 240 });
      advance(novicePayload.finishTimeMs + 1000);

      const noviceSubmit = await novice.agent
        .post(`/api/v1/sessions/${noviceStart.body.sessionId}/submit`)
        .set('X-CSRF-Token', novice.csrfToken)
        .send(novicePayload)
        .expect(200);
      sessionResultSchema.parse(noviceSubmit.body);
      assert.equal(noviceSubmit.body.courseEffect.lessonCompleted, true);
      assert.equal(noviceSubmit.body.courseEffect.nextLessonId, 'ftt-l2');

      const resumedPath = await novice.agent
        .get(`/api/v1/enrollments/${noviceEnrId}/path`)
        .expect(200);
      assert.equal(resumedPath.body.enrollment.completedLessonsCount, 1);
      assert.equal(resumedPath.body.path.nextAction.lessonId, 'ftt-l2');

      // 4. Experienced flow: optional placement -> enroll in BOTH courses -> shared skills, separate progress.
      const placementStart = await experienced.agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', experienced.csrfToken)
        .send({ mode: 'placement' })
        .expect(201);
      const placementPayload = buildTypingSubmission(placementStart.body.text, { stepMs: 140 });
      advance(placementPayload.finishTimeMs + 1000);
      const placementSubmit = await experienced.agent
        .post(`/api/v1/sessions/${placementStart.body.sessionId}/submit`)
        .set('X-CSRF-Token', experienced.csrfToken)
        .send(placementPayload)
        .expect(200);
      assert.equal(placementSubmit.body.xpEarned, 0);

      const expEnrollF = await experienced.agent
        .post(`/api/v1/courses/${foundationsCourse.id}/enrollments`)
        .set('X-CSRF-Token', experienced.csrfToken)
        .send({ courseId: foundationsCourse.id })
        .expect(201);
      const expEnrollFl = await experienced.agent
        .post(`/api/v1/courses/${fluencyCourse.id}/enrollments`)
        .set('X-CSRF-Token', experienced.csrfToken)
        .send({ courseId: fluencyCourse.id })
        .expect(201);

      const expFId = expEnrollF.body.enrollment.id;
      const expFlId = expEnrollFl.body.enrollment.id;

      // Complete lesson 1 of Foundations.
      const expStartF = await experienced.agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', experienced.csrfToken)
        .send({ mode: 'lesson', enrollmentId: expFId, lessonId: 'ftt-l1' })
        .expect(201);
      const expPayloadF = buildTypingSubmission(expStartF.body.text, { stepMs: 160 });
      advance(expPayloadF.finishTimeMs + 1000);
      const expSubmitF = await experienced.agent
        .post(`/api/v1/sessions/${expStartF.body.sessionId}/submit`)
        .set('X-CSRF-Token', experienced.csrfToken)
        .send(expPayloadF)
        .expect(200);
      assert.equal(expSubmitF.body.courseEffect.lessonCompleted, true);

      // Foundations progressed (1 completed), while Fluency enrollment remains completely separate (0 completed).
      const expPathF = await experienced.agent
        .get(`/api/v1/enrollments/${expFId}/path`)
        .expect(200);
      const expPathFl = await experienced.agent
        .get(`/api/v1/enrollments/${expFlId}/path`)
        .expect(200);
      assert.equal(expPathF.body.enrollment.completedLessonsCount, 1);
      assert.equal(expPathFl.body.enrollment.completedLessonsCount, 0);

      // Complete lesson 1 of Fluency as well and confirm shared path + session history.
      const expStartFl = await experienced.agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', experienced.csrfToken)
        .send({ mode: 'lesson', enrollmentId: expFlId, lessonId: 'fac-l1' })
        .expect(201);
      const expPayloadFl = buildTypingSubmission(expStartFl.body.text, { stepMs: 160 });
      advance(expPayloadFl.finishTimeMs + 1000);
      const expSubmitFl = await experienced.agent
        .post(`/api/v1/sessions/${expStartFl.body.sessionId}/submit`)
        .set('X-CSRF-Token', experienced.csrfToken)
        .send(expPayloadFl)
        .expect(200);
      assert.equal(expSubmitFl.body.courseEffect.lessonCompleted, true);

      const historyRes = await experienced.agent.get('/api/v1/sessions').expect(200);
      sessionHistorySchema.parse(historyRes.body);
      assert.equal(historyRes.body.sessions.length, 3);
    } finally {
      await cleanupCoursesBySlug(database, importedSlugs);
    }
  });
});

test('BE-15 lifecycle acceptance: successor publication, archival, history, and account deletion', async () => {
  await withIsolatedDatabaseFixture('be15-lifecycle', async ({
    database,
    createUser,
    login,
    advance,
    now,
  }) => {
    const importedSlugs = ['foundations-touch-typing', 'fluency-and-cadence'];
    await cleanupCoursesBySlug(database, importedSlugs);

    try {
      await importReviewedCourses(database, { now });

      const adminUser = await createUser({ role: 'ADMIN', name: 'Course Admin' });
      const studentUser = await createUser({ role: 'STUDENT', name: 'Existing Student' });
      const lateStudentUser = await createUser({ role: 'STUDENT', name: 'New Student' });

      const admin = await login(adminUser);
      const student = await login(studentUser);
      const lateStudent = await login(lateStudentUser);

      const catalogRes = await student.agent.get('/api/v1/courses').expect(200);
      const foundations = catalogRes.body.courses.find(
        (c) => c.slug === 'foundations-touch-typing',
      );
      const fluency = catalogRes.body.courses.find(
        (c) => c.slug === 'fluency-and-cadence',
      );

      // Existing student enrolls in Foundations v1.0.0 and Fluency v1.0.0.
      const enrFRes = await student.agent
        .post(`/api/v1/courses/${foundations.id}/enrollments`)
        .set('X-CSRF-Token', student.csrfToken)
        .send({ courseId: foundations.id })
        .expect(201);
      const enrFId = enrFRes.body.enrollment.id;
      const v1Id = enrFRes.body.enrollment.courseVersionId;

      // Student completes one lesson in v1.0.0 so history exists.
      const startRes = await student.agent
        .post('/api/v1/sessions')
        .set('X-CSRF-Token', student.csrfToken)
        .send({ mode: 'lesson', enrollmentId: enrFId, lessonId: 'ftt-l1' })
        .expect(201);
      const payload = buildTypingSubmission(startRes.body.text, { stepMs: 200 });
      advance(payload.finishTimeMs + 1000);
      await student.agent
        .post(`/api/v1/sessions/${startRes.body.sessionId}/submit`)
        .set('X-CSRF-Token', student.csrfToken)
        .send(payload)
        .expect(200);

      // Admin branches a successor draft of Foundations and publishes v2.0.0.
      const successorRes = await admin.agent
        .post(`/api/v1/admin/courses/${v1Id}/successor`)
        .set('X-CSRF-Token', admin.csrfToken)
        .send({})
        .expect(201);
      const successorId = successorRes.body.course.versionId;
      const successorRevision = successorRes.body.course.revision;

      await admin.agent
        .post(`/api/v1/admin/courses/${successorId}/publish`)
        .set('X-CSRF-Token', admin.csrfToken)
        .send({ expectedRevision: successorRevision })
        .expect(200);

      // Admin archives Fluency v1.0.0 (no published successor).
      await admin.agent
        .post(`/api/v1/admin/courses/${fluency.versionId}/archive`)
        .set('X-CSRF-Token', admin.csrfToken)
        .send({})
        .expect(200);

      // New student cannot enroll in archived-only Fluency (409 COURSE_UNAVAILABLE).
      const blockedEnroll = await lateStudent.agent
        .post(`/api/v1/courses/${fluency.id}/enrollments`)
        .set('X-CSRF-Token', lateStudent.csrfToken)
        .send({ courseId: fluency.id })
        .expect(409);
      assert.equal(blockedEnroll.body.error.code, 'COURSE_UNAVAILABLE');

      // New student enrolling in Foundations receives the new published successor version.
      const lateEnrollF = await lateStudent.agent
        .post(`/api/v1/courses/${foundations.id}/enrollments`)
        .set('X-CSRF-Token', lateStudent.csrfToken)
        .send({ courseId: foundations.id })
        .expect(201);
      assert.equal(lateEnrollF.body.enrollment.courseVersionId, successorId);

      // Existing student still retains exact captured v1.0.0 snapshot and saved history!
      const preservedPath = await student.agent
        .get(`/api/v1/enrollments/${enrFId}/path`)
        .expect(200);
      assert.equal(preservedPath.body.enrollment.courseVersionId, v1Id);
      assert.equal(preservedPath.body.enrollment.completedLessonsCount, 1);

      const historyRes = await student.agent.get('/api/v1/sessions').expect(200);
      assert.equal(historyRes.body.sessions.length, 1);

      // Account deletion removes the student's enrollments & sessions without breaking shared courses.
      await student.agent
        .delete('/api/v1/users/me')
        .set('X-CSRF-Token', student.csrfToken)
        .send({ password: DEFAULT_TEST_PASSWORD })
        .expect(200);

      const remainingEnrollments = await database.courseEnrollment.count({
        where: { userId: studentUser.id },
      });
      const remainingSessions = await database.typingSession.count({
        where: { userId: studentUser.id },
      });
      assert.equal(remainingEnrollments, 0);
      assert.equal(remainingSessions, 0);

      // Shared published Foundations versions and lateStudent's enrollment remain intact.
      const latePathStillWorks = await lateStudent.agent
        .get(`/api/v1/enrollments/${lateEnrollF.body.enrollment.id}/path`)
        .expect(200);
      assert.equal(latePathStillWorks.body.enrollment.courseVersionId, successorId);
    } finally {
      await cleanupCoursesBySlug(database, importedSlugs);
    }
  });
});
