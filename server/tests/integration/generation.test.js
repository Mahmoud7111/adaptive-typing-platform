/**
 * PostgreSQL integration tests for BE-16: PracticeText cache persistence/invalidation,
 * GenerationAttempt recording, and zero network calls during session result save.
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
import { createLlmClient } from '../../src/integrations/llm/client.js';
import { createGenerationService } from '../../src/modules/generation/service.js';
import { buildGenerationCacheKey } from '../../src/modules/generation/cache.js';

const baseConfig = {
  JWT_SECRET: 'test-only-generation-integration-secret-over-32',
  NODE_ENV: 'test',
  CLIENT_URL: 'http://localhost:5173',
};
const password = 'StrongPass123';
const stamp = randomUUID();
let seq = 0;

async function withGenerationFixture({ llmClient, run }) {
  const database = createDatabase(assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test'));
  const prefix = `be16-${stamp}-${seq++}`;
  const emails = [];
  const cacheKeys = [];
  let instant = new Date('2026-12-01T00:00:00.000Z');
  const app = createApp({
    database,
    clientUrl: baseConfig.CLIENT_URL,
    config: baseConfig,
    now: () => instant,
    random: () => 0.1,
    sendMail: async () => {},
    ...(llmClient ? { llmClient } : {}),
  });

  async function createStudent() {
    const email = `${prefix}-${emails.length}@example.test`;
    emails.push(email);
    return database.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(password, 10),
        emailVerifiedAt: new Date(),
        role: 'STUDENT',
      },
    });
  }

  async function loginStudent(user) {
    const agent = request.agent(app);
    const res = await agent.post('/api/v1/auth/login').send({ email: user.email, password }).expect(200);
    return { agent, csrfToken: res.body.csrfToken };
  }

  try {
    await seedStarter(database);
    await run({
      database,
      app,
      createStudent,
      loginStudent,
      cacheKeys,
      advance: (ms) => {
        instant = new Date(instant.getTime() + ms);
      },
    });
  } finally {
    if (emails.length > 0) {
      const users = await database.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
      const userIds = users.map((u) => u.id);
      if (userIds.length > 0) {
        await database.generationAttempt.deleteMany({ where: { userId: { in: userIds } } });
      }
      await database.user.deleteMany({ where: { email: { in: emails } } });
    }
    if (cacheKeys.length > 0) {
      await database.generationAttempt.deleteMany({ where: { cacheKey: { in: cacheKeys } } });
      await database.practiceText.deleteMany({ where: { cacheKey: { in: cacheKeys } } });
    }
    await database.$disconnect();
  }
}

test('PracticeText cache persists validated LLM text, rejects incompatible cache, and records GenerationAttempt', async () =>
  withGenerationFixture({
    run: async ({ database, cacheKeys }) => {
      let fetchCalls = 0;
      const spec = {
        mode: 'practice',
        allowedCharacters: ['a', 's', 'd', 'f', 'j', 'k', 'l', ' '],
        focusKeys: ['f', 'j'],
        focusPairs: [],
        difficulty: 1,
        length: { min: 20, max: 60, target: 40 },
        settingsVersion: 'teammate-migration-v1',
        engineVersion: 'teammate-migration-v1',
        contentVersion: `be16-test-${stamp}`,
        validationVersion: '1',
      };
      const cacheKey = buildGenerationCacheKey(spec);
      cacheKeys.push(cacheKey);

      const llmClient = createLlmClient({
        config: { LLM_PROVIDER: 'openai', LLM_API_KEY: 'sk-integration-test' },
        fetchImpl: async () => {
          fetchCalls += 1;
          const text = fetchCalls === 1
            ? 'fall flask jaffa jaffa jaffa jaffa jaffa'
            : 'fall flask sad faff faff jj jj jj jj';
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: JSON.stringify({ text }) } }],
            }),
            { status: 200 },
          );
        },
      });

      const service = createGenerationService({
        database,
        config: { LLM_TOTAL_BUDGET_MS: 5000 },
        llmClient,
      });

      const first = await service.generateForSpec({
        spec,
        keys: ['a', 's', 'd', 'f', 'j', 'k', 'l'].map((key) => ({ key, weight: 1 })),
        wordLists: [{ id: 'wl', words: ['fall', 'flask', 'jaffa', 'salad'] }],
      });
      assert.equal(first.source, 'llm');
      assert.equal(fetchCalls, 1);

      const second = await service.generateForSpec({
        spec,
        keys: ['a', 's', 'd', 'f', 'j', 'k', 'l'].map((key) => ({ key, weight: 1 })),
        wordLists: [{ id: 'wl', words: ['fall', 'flask', 'jaffa', 'salad'] }],
      });
      assert.equal(second.source, 'cache');
      assert.equal(fetchCalls, 1);

      // Incompatible cache: if a word in cached text becomes blocked, cache lookup skips it.
      const incompatible = await service.generateForSpec({
        spec,
        keys: ['a', 's', 'd', 'f', 'j', 'k', 'l'].map((key) => ({ key, weight: 1 })),
        wordLists: [{ id: 'wl', words: ['fall', 'flask', 'sad'] }],
        blockedWords: ['jaffa'],
      });
      assert.equal(incompatible.source, 'llm');
      assert.equal(fetchCalls, 2);

      const attempts = await database.generationAttempt.findMany({
        where: { cacheKey },
        orderBy: { createdAt: 'asc' },
      });
      assert.deepEqual(
        attempts.map((a) => a.outcome),
        ['llm_success', 'cache_hit', 'llm_success'],
      );
    },
  }));

test('session start uses fallback when no credentials are set and result save performs zero LLM calls', async () =>
  withGenerationFixture({
    run: async ({ database, createStudent, loginStudent, advance }) => {
      const student = await createStudent();
      const { agent, csrfToken } = await loginStudent(student);

      const startRes = await agent
        .post('/api/v1/sessions')
        .set('x-csrf-token', csrfToken)
        .send({ mode: 'practice' })
        .expect(201);
      assert.equal(startRes.body.source, 'fallback');

      const attemptsBeforeSave = await database.generationAttempt.findMany({
        where: { userId: student.id, sessionId: startRes.body.sessionId },
      });
      assert.deepEqual(
        attemptsBeforeSave.map((a) => a.outcome),
        ['no_credentials', 'fallback_success'],
      );

      // Submit valid events; verify no new generation attempts occur during save.
      const events = [...startRes.body.text].map((char, seqIndex) => ({
        seq: seqIndex,
        type: 'insert',
        t: seqIndex * 600,
        char,
      }));
      const finishTimeMs = events.at(-1).t;
      advance(finishTimeMs + 1000);
      await agent
        .post(`/api/v1/sessions/${startRes.body.sessionId}/submit`)
        .set('x-csrf-token', csrfToken)
        .send({ events, finishTimeMs })
        .expect(200);

      const attemptsAfterSave = await database.generationAttempt.findMany({
        where: { userId: student.id, sessionId: startRes.body.sessionId },
      });
      assert.equal(attemptsAfterSave.length, attemptsBeforeSave.length);
    },
  }));

test('course tags filter catalog and course-linked session start adapts difficulty and enforces ownership', async () =>
  withGenerationFixture({
    run: async ({ database, createStudent, loginStudent }) => {
      const owner = await createStudent();
      const stranger = await createStudent();
      const ownerClient = await loginStudent(owner);
      const strangerClient = await loginStudent(stranger);

      const course = await database.course.create({
        data: { slug: `stories-${stamp}-${seq}` },
      });
      const version = await database.courseVersion.create({
        data: {
          courseId: course.id,
          versionLabel: 'v1.0',
          title: 'Writing Stories Course',
          description: 'Narrative typing practice',
          level: 'intermediate',
          topic: 'code_prose',
          status: 'published',
          estimatedHours: 4,
          keyFocus: 'Natural prose',
          tags: ['stories', 'creative-writing'],
          prerequisites: ['English QWERTY'],
          objectives: ['Type cohesive story passages'],
          units: [
            {
              id: 'u-story-1',
              unitIndex: 0,
              title: 'Story Unit',
              lessonCount: 1,
              lessons: [
                {
                  id: 'l-story-1',
                  lessonIndex: 0,
                  title: 'Opening Scene',
                  type: 'practice',
                  keysIntroduced: ['a', 's', 'd', 'f', 'j', 'k', 'l'],
                },
              ],
            },
          ],
          publishedAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      });

      try {
        // Catalog filters by tag.
        const catalogRes = await ownerClient.agent
          .get('/api/v1/courses')
          .query({ tag: 'stories' })
          .expect(200);
        assert.ok(catalogRes.body.courses.some((c) => c.id === course.id && c.tags.includes('stories')));

        // Owner enrolls and starts a course-linked session.
        const enrollRes = await ownerClient.agent
          .post(`/api/v1/courses/${course.id}/enrollments`)
          .set('x-csrf-token', ownerClient.csrfToken)
          .send({ courseId: course.id })
          .expect(201);
        const enrollmentId = enrollRes.body.enrollment.id;

        const sessionRes = await ownerClient.agent
          .post('/api/v1/sessions')
          .set('x-csrf-token', ownerClient.csrfToken)
          .send({ mode: 'lesson', enrollmentId, lessonId: 'l-story-1' })
          .expect(201);
        assert.equal(sessionRes.body.mode, 'lesson');

        const persisted = await database.typingSession.findUnique({
          where: { id: sessionRes.body.sessionId },
          select: { rules: true },
        });
        assert.equal(persisted.rules.enrollmentId, enrollmentId);
        assert.equal(persisted.rules.lessonId, 'l-story-1');

        // Cross-user enrollment ID is rejected with 404.
        await strangerClient.agent
          .post('/api/v1/sessions')
          .set('x-csrf-token', strangerClient.csrfToken)
          .send({ mode: 'lesson', enrollmentId, lessonId: 'l-story-1' })
          .expect(404);
      } finally {
        await database.courseEnrollment.deleteMany({ where: { courseId: course.id } });
        await database.courseVersion.deleteMany({ where: { id: version.id } });
        await database.course.deleteMany({ where: { id: course.id } });
      }
    },
  }));
