/**
 * Integration tests for BE-11: published course catalog, draft isolation,
 * owned enrollments, concurrency/retry idempotency, archival, and resumable paths.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import {
  courseCatalogResponseSchema,
  courseDetailResponseSchema,
  enrollCourseResponseSchema,
  myEnrollmentsResponseSchema,
  ownedEnrollmentPathResponseSchema,
} from '@typeflow/shared';
import { createApp } from '../../src/app.js';
import { createDatabase } from '../../src/db/prisma.js';
import { assertLocalDatabase } from '../../../scripts/database-target.js';
import { seedStarter } from '../../src/modules/settings/starter.js';

const config = {
  JWT_SECRET: 'test-only-course-enrollment-secret-longer-than-32',
  NODE_ENV: 'test',
  CLIENT_URL: 'http://localhost:5173',
};
const password = 'StrongPass123';
const stamp = randomUUID();
let sequence = 0;

/** Build sample ordered units JSON with intentionally unsorted input to verify normalization. */
function sampleUnits(prefix) {
  return [
    {
      id: `${prefix}-u2`,
      unitIndex: 1,
      title: 'Top Row',
      description: 'Upper row reach',
      lessonCount: 1,
      lessons: [
        {
          id: `${prefix}-l3`,
          lessonIndex: 0,
          title: 'E and I Keys',
          type: 'checkpoint',
          keysIntroduced: ['e', 'i'],
        },
      ],
    },
    {
      id: `${prefix}-u1`,
      unitIndex: 0,
      title: 'Home Row Foundations',
      description: 'Beginner anchor keys',
      lessonCount: 2,
      lessons: [
        {
          id: `${prefix}-l2`,
          lessonIndex: 1,
          title: 'D and K Keys',
          type: 'practice',
          keysIntroduced: ['d', 'k'],
        },
        {
          id: `${prefix}-l1`,
          lessonIndex: 0,
          title: 'F and J Anchors',
          type: 'lesson',
          keysIntroduced: ['f', 'j'],
        },
      ],
    },
  ];
}

/** Provision isolated test users, courses, and cleanup against typeflow_test. */
async function withFixture(run) {
  const database = createDatabase(assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test'));
  const prefix = `be11-${stamp}-${sequence++}`;
  const createdEmails = [];
  const createdCourseIds = [];
  const app = createApp({
    database,
    clientUrl: config.CLIENT_URL,
    config,
    now: () => new Date('2026-11-30T12:00:00.000Z'),
    random: () => 0.1,
    sendMail: async () => {},
  });

  async function createUser(role = 'STUDENT') {
    const email = `${prefix}-u${createdEmails.length}@example.test`;
    createdEmails.push(email);
    return database.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(password, 10),
        emailVerifiedAt: new Date(),
        role,
      },
    });
  }

  async function loginAs(user) {
    const agent = request.agent(app);
    const response = await agent
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    return { agent, csrfToken: response.body.csrfToken };
  }

  async function createCourseWithVersion({
    slugSuffix,
    status = 'published',
    title = 'Foundations Course',
    level = 'beginner',
    topic = 'foundations',
    versionLabel = 'v1.0',
    units = sampleUnits(`${prefix}-${slugSuffix}`),
    publishedAt = status === 'draft' ? null : new Date('2026-11-01T00:00:00.000Z'),
  }) {
    const course = await database.course.create({
      data: { slug: `${prefix}-${slugSuffix}` },
    });
    createdCourseIds.push(course.id);

    const version = await database.courseVersion.create({
      data: {
        courseId: course.id,
        versionLabel,
        title,
        description: `${title} description`,
        level,
        topic,
        status,
        estimatedHours: 4,
        keyFocus: 'Home row accuracy',
        prerequisites: ['English QWERTY'],
        objectives: ['Type home row keys without looking'],
        units,
        publishedAt,
      },
    });

    return { course, version };
  }

  try {
    await seedStarter(database);
    await run({
      database,
      app,
      prefix,
      createUser,
      loginAs,
      createCourseWithVersion,
    });
  } finally {
    if (createdCourseIds.length > 0) {
      await database.courseEnrollment.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await database.courseVersion.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await database.course.deleteMany({
        where: { id: { in: createdCourseIds } },
      });
    }
    if (createdEmails.length > 0) {
      await database.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
    await database.$disconnect();
  }
}

test('published-only catalog search/filters and safe detail hide drafts and support archived snapshots', async () =>
  withFixture(async ({ app, prefix, createCourseWithVersion }) => {
    const published = await createCourseWithVersion({
      slugSuffix: 'pub-foundations',
      status: 'published',
      title: `${prefix} Public Foundations`,
      level: 'beginner',
      topic: 'foundations',
    });
    const draft = await createCourseWithVersion({
      slugSuffix: 'secret-draft',
      status: 'draft',
      title: `${prefix} Secret Draft Course`,
      level: 'beginner',
      topic: 'foundations',
    });
    const archived = await createCourseWithVersion({
      slugSuffix: 'old-archived',
      status: 'archived',
      title: `${prefix} Archived Speed Course`,
      level: 'intermediate',
      topic: 'speed',
    });

    // Search matching the common prefix must return only the published course, never the draft.
    const catalogRes = await request(app)
      .get('/api/v1/courses')
      .query({ search: prefix })
      .expect(200);
    const catalog = courseCatalogResponseSchema.parse(catalogRes.body);
    assert.deepEqual(
      catalog.courses.map((c) => c.id),
      [published.course.id],
    );

    // Searching explicitly for the draft slug must still return empty results.
    const draftSearchRes = await request(app)
      .get('/api/v1/courses')
      .query({ search: 'secret-draft' })
      .expect(200);
    assert.equal(draftSearchRes.body.courses.length, 0);

    // Archived snapshot inspection is available when status=archived is requested.
    const archivedRes = await request(app)
      .get('/api/v1/courses')
      .query({ search: prefix, status: 'archived', level: 'intermediate' })
      .expect(200);
    assert.deepEqual(
      archivedRes.body.courses.map((c) => c.id),
      [archived.course.id],
    );

    // Detail endpoint resolves by slug or UUID and sorts units/lessons deterministically.
    const detailRes = await request(app)
      .get(`/api/v1/courses/${published.course.slug}`)
      .expect(200);
    const detail = courseDetailResponseSchema.parse(detailRes.body);
    assert.equal(detail.units[0].unitIndex, 0);
    assert.equal(detail.units[0].lessons[0].lessonIndex, 0);
    assert.equal(detail.units[0].lessons[1].lessonIndex, 1);

    // Draft detail must return 404.
    await request(app).get(`/api/v1/courses/${draft.course.id}`).expect(404);
    await request(app).get(`/api/v1/courses/${draft.course.slug}`).expect(404);
  }));

test('enroll blocks draft leakage, enforces idempotent retries and concurrency, and rejects archived courses while keeping existing access', async () =>
  withFixture(async ({ database, createUser, loginAs, createCourseWithVersion }) => {
    const student = await createUser('STUDENT');
    const { agent, csrfToken } = await loginAs(student);

    const draft = await createCourseWithVersion({
      slugSuffix: 'draft-only',
      status: 'draft',
      title: 'Hidden Draft',
    });
    const activeCourse = await createCourseWithVersion({
      slugSuffix: 'active-course',
      status: 'published',
      title: 'Beginner Touch Typing',
    });
    const archivedCourse = await createCourseWithVersion({
      slugSuffix: 'archived-only',
      status: 'archived',
      title: 'Retired Course',
    });

    // Draft-only course must return 404 (not 409) so draft existence is never leaked.
    await agent
      .post(`/api/v1/courses/${draft.course.id}/enrollments`)
      .set('x-csrf-token', csrfToken)
      .send({ courseId: draft.course.id })
      .expect(404);

    // Archived-only course rejects new enrollments with 409 COURSE_UNAVAILABLE.
    const archivedErr = await agent
      .post(`/api/v1/courses/${archivedCourse.course.id}/enrollments`)
      .set('x-csrf-token', csrfToken)
      .send({ courseId: archivedCourse.course.id })
      .expect(409);
    assert.equal(archivedErr.body.error.code, 'COURSE_UNAVAILABLE');

    // Concurrent enrollment requests resolve to a single row and identical enrollment ID.
    const concurrentResponses = await Promise.all([
      agent
        .post(`/api/v1/courses/${activeCourse.course.id}/enrollments`)
        .set('x-csrf-token', csrfToken)
        .send({ courseId: activeCourse.course.id }),
      agent
        .post(`/api/v1/courses/${activeCourse.course.id}/enrollments`)
        .set('x-csrf-token', csrfToken)
        .send({ courseId: activeCourse.course.id }),
      agent
        .post(`/api/v1/courses/${activeCourse.course.id}/enrollments`)
        .set('x-csrf-token', csrfToken)
        .send({ courseId: activeCourse.course.id }),
    ]);

    for (const res of concurrentResponses) {
      assert.equal(res.status, 201);
      enrollCourseResponseSchema.parse(res.body);
    }
    const enrollmentIds = new Set(concurrentResponses.map((res) => res.body.enrollment.id));
    assert.equal(enrollmentIds.size, 1);

    const enrollmentId = concurrentResponses[0].body.enrollment.id;
    const dbRows = await database.courseEnrollment.findMany({
      where: { userId: student.id, courseId: activeCourse.course.id },
    });
    assert.equal(dbRows.length, 1);
    assert.equal(dbRows[0].courseVersionId, activeCourse.version.id);

    // Archive the enrolled version: existing enrollment and path access remain intact.
    await database.courseVersion.update({
      where: { id: activeCourse.version.id },
      data: { status: 'archived' },
    });

    const myRes = await agent.get('/api/v1/users/me/enrollments').expect(200);
    const myData = myEnrollmentsResponseSchema.parse(myRes.body);
    assert.equal(myData.enrollments.length, 1);
    assert.equal(myData.enrollments[0].courseVersionId, activeCourse.version.id);

    const pathAfterArchive = await agent
      .get(`/api/v1/enrollments/${enrollmentId}/path`)
      .expect(200);
    ownedEnrollmentPathResponseSchema.parse(pathAfterArchive.body);

    // Publish a successor version: re-enrolling creates a separate version-owned enrollment.
    const v2 = await database.courseVersion.create({
      data: {
        courseId: activeCourse.course.id,
        versionLabel: 'v2.0',
        title: 'Beginner Touch Typing v2',
        description: 'Updated curriculum',
        level: 'beginner',
        topic: 'foundations',
        status: 'published',
        estimatedHours: 5,
        keyFocus: 'Home + Top row',
        prerequisites: ['English QWERTY'],
        objectives: ['Master home and top row'],
        units: sampleUnits(`${activeCourse.course.slug}-v2`),
        publishedAt: new Date('2026-11-15T00:00:00.000Z'),
      },
    });

    const v2EnrollRes = await agent
      .post(`/api/v1/courses/${activeCourse.course.id}/enrollments`)
      .set('x-csrf-token', csrfToken)
      .send({ courseId: activeCourse.course.id })
      .expect(201);
    assert.equal(v2EnrollRes.body.enrollment.courseVersionId, v2.id);
    assert.notEqual(v2EnrollRes.body.enrollment.id, enrollmentId);
  }));

test('cross-user isolation, role checks, and beginner/partial path resumption', async () =>
  withFixture(async ({ app, database, prefix, createUser, loginAs, createCourseWithVersion }) => {
    const alice = await createUser('STUDENT');
    const bob = await createUser('STUDENT');
    const admin = await createUser('ADMIN');

    const aliceClient = await loginAs(alice);
    const bobClient = await loginAs(bob);
    const adminClient = await loginAs(admin);

    const courseData = await createCourseWithVersion({
      slugSuffix: 'resumable',
      status: 'published',
      title: 'Resumable Foundations',
    });

    // Unauthenticated and ADMIN requests are rejected on student-only routes.
    await request(app).get('/api/v1/users/me/enrollments').expect(401);
    await adminClient.agent.get('/api/v1/users/me/enrollments').expect(403);
    await request(app).get('/api/v1/progress').expect(401);
    await adminClient.agent.get('/api/v1/progress').expect(403);

    // Alice enrolls with empty progress -> resumes valid beginner work (Unit 0, Lesson 0).
    const enrollRes = await aliceClient.agent
      .post(`/api/v1/courses/${courseData.course.id}/enrollments`)
      .set('x-csrf-token', aliceClient.csrfToken)
      .send({ courseId: courseData.course.id })
      .expect(201);
    const enrollmentId = enrollRes.body.enrollment.id;
    assert.equal(enrollRes.body.enrollment.progressPercent, 0);
    assert.equal(enrollRes.body.enrollment.currentUnit.index, 0);
    assert.equal(enrollRes.body.enrollment.currentLesson.index, 0);
    assert.equal(
      enrollRes.body.enrollment.currentLesson.id,
      `${prefix}-resumable-l1`,
    );

    const emptyPathRes = await aliceClient.agent
      .get(`/api/v1/enrollments/${enrollmentId}/path`)
      .expect(200);
    const emptyPath = ownedEnrollmentPathResponseSchema.parse(emptyPathRes.body);
    assert.equal(emptyPath.path.progressPercent, 0);
    assert.equal(emptyPath.path.nextAction.lessonId, `${prefix}-resumable-l1`);
    assert.equal(emptyPath.path.units[0].status, 'available');
    assert.equal(emptyPath.path.units[0].lessons[0].status, 'available');
    assert.equal(emptyPath.path.units[0].lessons[0].isNextAction, true);
    assert.equal(emptyPath.path.units[0].lessons[1].status, 'locked');

    // Cross-user access: Bob cannot see Alice's enrollment in his list or fetch her path.
    const bobListRes = await bobClient.agent.get('/api/v1/users/me/enrollments').expect(200);
    assert.equal(bobListRes.body.enrollments.length, 0);
    await bobClient.agent.get(`/api/v1/enrollments/${enrollmentId}/path`).expect(404);

    // Partial progress persistence advances nextAction and unit/lesson states.
    await database.courseEnrollment.update({
      where: { id: enrollmentId },
      data: { completedLessonIds: [`${prefix}-resumable-l1`] },
    });

    const partialPathRes = await aliceClient.agent
      .get(`/api/v1/enrollments/${enrollmentId}/path`)
      .expect(200);
    const partialPath = ownedEnrollmentPathResponseSchema.parse(partialPathRes.body);
    assert.equal(partialPath.path.completedLessonsCount, 1);
    assert.equal(partialPath.path.totalLessonsCount, 3);
    assert.equal(partialPath.path.progressPercent, 33);
    assert.equal(partialPath.path.units[0].status, 'in-progress');
    assert.equal(partialPath.path.units[0].lessons[0].status, 'completed');
    assert.equal(partialPath.path.units[0].lessons[1].status, 'available');
    assert.equal(partialPath.path.units[0].lessons[1].isNextAction, true);
    assert.equal(partialPath.path.nextAction.lessonId, `${prefix}-resumable-l2`);
  }));
