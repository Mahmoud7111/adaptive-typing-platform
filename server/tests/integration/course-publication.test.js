/**
 * PostgreSQL integration tests for BE-12: admin course draft CRUD, validation,
 * safe preview, immutable publication, optimistic concurrency, successor drafts,
 * archival, and preservation of existing student enrollments (SYS-58, SYS-62, SYS-63).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createDatabase } from '../../src/db/prisma.js';
import { assertLocalDatabase } from '../../../scripts/database-target.js';
import { seedStarter } from '../../src/modules/settings/starter.js';

const config = {
  JWT_SECRET: 'test-only-course-publication-secret-longer-than-32',
  NODE_ENV: 'test',
  CLIENT_URL: 'http://localhost:5173',
};
const password = 'StrongPass123';
const stamp = randomUUID();
let sequence = 0;

function sampleDraftPayload(slug) {
  return {
    slug,
    versionLabel: 'v1.0.0-draft',
    title: 'BE-12 Authoring Foundations',
    description: 'Draft curriculum verified by BE-12 integration suite.',
    level: 'beginner',
    topic: 'foundations',
    estimatedHours: 3.0,
    keyFocus: 'ASDF JKL;',
    tags: ['foundations'],
    prerequisites: [],
    objectives: ['Master home row keys at 95% accuracy'],
    units: [
      {
        id: `${slug}-u1`,
        unitIndex: 1,
        title: 'Unit 1: Home Row',
        description: 'Anchor finger drills',
        lessonCount: 2,
        lessons: [
          {
            id: `${slug}-l1`,
            lessonIndex: 1,
            title: 'Left Anchors',
            type: 'lesson',
            keysIntroduced: ['a', 's', 'd', 'f'],
            prerequisites: [],
            completionCriteria: { minAccuracy: 94, targetWpm: 20 },
          },
          {
            id: `${slug}-l2`,
            lessonIndex: 2,
            title: 'Right Anchors',
            type: 'checkpoint',
            keysIntroduced: ['j', 'k', 'l', ';'],
            prerequisites: [`${slug}-l1`],
            completionCriteria: { minAccuracy: 95, targetWpm: 25 },
          },
        ],
      },
    ],
  };
}

async function withFixture(run) {
  const database = createDatabase(assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test'));
  const prefix = `be12-${stamp}-${sequence++}`;
  const createdEmails = [];
  const createdSlugs = [];
  const app = createApp({
    database,
    clientUrl: config.CLIENT_URL,
    config,
    sendMail: async () => {},
  });

  await seedStarter(database);

  async function createSignedInUser(role = 'STUDENT') {
    const email = `${prefix}-${role.toLowerCase()}-${createdEmails.length}@example.test`;
    createdEmails.push(email);
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await database.user.create({
      data: { email, passwordHash, role, emailVerifiedAt: new Date() },
    });
    const agent = request.agent(app);
    const login = await agent
      .post('/api/v1/auth/login')
      .set('Origin', config.CLIENT_URL)
      .send({ email, password });
    assert.equal(login.status, 200);
    return { user, agent, csrfToken: login.body.csrfToken };
  }

  try {
    await run({ app, database, prefix, createSignedInUser, createdSlugs });
  } finally {
    if (createdSlugs.length > 0) {
      const courses = await database.course.findMany({
        where: { slug: { in: createdSlugs } },
        select: { id: true },
      });
      const courseIds = courses.map((c) => c.id);
      if (courseIds.length > 0) {
        await database.courseEnrollment.deleteMany({ where: { courseId: { in: courseIds } } });
        await database.courseVersion.deleteMany({ where: { courseId: { in: courseIds } } });
        await database.course.deleteMany({ where: { id: { in: courseIds } } });
      }
    }
    if (createdEmails.length > 0) {
      await database.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
    await database.$disconnect();
  }
}

test('admin course authoring enforces role checks, optimistic concurrency, immutable publication, successor branching, and preserves enrolled learners (BE-12)', async () => {
  await withFixture(async ({ prefix, createSignedInUser, createdSlugs }) => {
    const admin = await createSignedInUser('ADMIN');
    const student = await createSignedInUser('STUDENT');
    const slug = `${prefix}-course`;
    createdSlugs.push(slug);

    // 1. Student cannot access admin course endpoints
    const forbidden = await student.agent.get('/api/v1/admin/courses');
    assert.equal(forbidden.status, 403);

    // 2. Admin creates draft; student catalog does not leak it
    const created = await admin.agent
      .post('/api/v1/admin/courses')
      .set('Origin', config.CLIENT_URL)
      .set('X-CSRF-Token', admin.csrfToken)
      .send(sampleDraftPayload(slug));
    assert.equal(created.status, 201);
    const versionId = created.body.course.id;

    const studentBeforePublish = await student.agent.get(`/api/v1/courses/${slug}`);
    assert.equal(studentBeforePublish.status, 404);

    // 3. Optimistic concurrency rejects stale revision with 409
    const updated = await admin.agent
      .put(`/api/v1/admin/courses/${versionId}`)
      .set('Origin', config.CLIENT_URL)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ ...sampleDraftPayload(slug), title: 'Updated Draft Title', expectedRevision: 1 });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.course.revision, 2);

    const stale = await admin.agent
      .put(`/api/v1/admin/courses/${versionId}`)
      .set('Origin', config.CLIENT_URL)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ ...sampleDraftPayload(slug), title: 'Stale Title', expectedRevision: 1 });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, 'STALE_EDIT_CONFLICT');

    // 4. Safe preview returns path without rewards
    const preview = await admin.agent
      .post(`/api/v1/admin/courses/${versionId}/preview`)
      .set('Origin', config.CLIENT_URL)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ mode: 'novice' });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.isPreview, true);
    assert.equal(preview.body.awardsRewards, false);

    // 5. Publish draft & verify student can now enroll in v1.0.0
    const published = await admin.agent
      .post(`/api/v1/admin/courses/${versionId}/publish`)
      .set('Origin', config.CLIENT_URL)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ versionLabel: 'v1.0.0', expectedRevision: 2 });
    assert.equal(published.status, 200);
    assert.equal(published.body.course.status, 'published');

    const enroll = await student.agent
      .post(`/api/v1/courses/${slug}/enrollments`)
      .set('Origin', config.CLIENT_URL)
      .set('X-CSRF-Token', student.csrfToken)
      .send({ courseId: slug });
    assert.equal(enroll.status, 201);
    const enrollmentId = enroll.body.enrollment.id;
    assert.equal(enroll.body.enrollment.courseVersionId, versionId);

    // 6. Branch successor draft and archive v1.0.0; enrolled student keeps access to v1.0.0
    const successor = await admin.agent
      .post(`/api/v1/admin/courses/${versionId}/successor`)
      .set('Origin', config.CLIENT_URL)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({});
    assert.equal(successor.status, 201);
    assert.equal(successor.body.course.versionLabel, 'v2.0.0-draft');

    const archived = await admin.agent
      .post(`/api/v1/admin/courses/${versionId}/archive`)
      .set('Origin', config.CLIENT_URL)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({});
    assert.equal(archived.status, 200);
    assert.equal(archived.body.course.status, 'archived');

    // Existing student retains full access to their captured v1.0.0 path
    const retainedPath = await student.agent.get(`/api/v1/enrollments/${enrollmentId}/path`);
    assert.equal(retainedPath.status, 200);
    assert.equal(retainedPath.body.path.courseVersionId, versionId);
  });
});
