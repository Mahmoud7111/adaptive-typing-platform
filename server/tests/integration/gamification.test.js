/**
 * PostgreSQL integration tests for BE-18: lossless concurrent/retry reward persistence,
 * XpEvent uniqueness, placement exclusion, timed test mastery isolation,
 * timezone/day updates, one-time badges, and legacy aggregate XP backfill.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { gamificationResponseSchema } from '@typeflow/shared';
import { createApp } from '../../src/app.js';
import { createDatabase } from '../../src/db/prisma.js';
import { assertLocalDatabase } from '../../../scripts/database-target.js';
import { seedStarter } from '../../src/modules/settings/starter.js';
import { createSessionService } from '../../src/modules/sessions/service.js';
import { backfillLegacyXpEvents } from '../../src/modules/gamification/service.js';

const config = {
  JWT_SECRET: 'test-only-gamification-secret-longer-than-32',
  NODE_ENV: 'test',
  CLIENT_URL: 'http://localhost:5173',
};
const password = 'StrongPass123';
const stamp = randomUUID();
let seq = 0;

function eventsFor(text, stepMs = 300) {
  const events = [...text].map((char, index) => ({
    seq: index,
    type: 'insert',
    t: index * stepMs,
    char,
  }));
  return {
    events,
    finishTimeMs: events.at(-1).t,
  };
}

async function withGamificationFixture(run) {
  const database = createDatabase(assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test'));
  const prefix = `be18-${stamp}-${seq++}`;
  const emails = [];
  let instant = new Date('2026-12-10T10:00:00.000Z');
  const app = createApp({
    database,
    clientUrl: config.CLIENT_URL,
    config,
    now: () => instant,
    random: () => 0.1,
    sendMail: async () => {},
  });

  async function createStudent(overrides = {}) {
    const email = `${prefix}-${emails.length}@example.test`;
    emails.push(email);
    return database.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(password, 10),
        emailVerifiedAt: new Date(),
        role: 'STUDENT',
        ...overrides,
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
      advance: (ms) => {
        instant = new Date(instant.getTime() + ms);
      },
      setTime: (date) => {
        instant = date;
      },
    });
  } finally {
    if (emails.length > 0) {
      await database.user.deleteMany({ where: { email: { in: emails } } });
    }
    await database.$disconnect();
  }
}

test('concurrent submissions, retries, conflicts, and one-time badges preserve exact totals', async () =>
  withGamificationFixture(async ({ database, createStudent, loginStudent, advance }) => {
    const student = await createStudent();
    const { agent, csrfToken } = await loginStudent(student);

    const start1 = (await agent.post('/api/v1/sessions').set('x-csrf-token', csrfToken).send({ mode: 'practice' }).expect(201)).body;
    const start2 = (await agent.post('/api/v1/sessions').set('x-csrf-token', csrfToken).send({ mode: 'practice' }).expect(201)).body;

    const payload1 = eventsFor(start1.text, 250);
    const payload2 = eventsFor(start2.text, 250);
    advance(Math.max(payload1.finishTimeMs, payload2.finishTimeMs) + 2000);

    // Concurrent two-session submissions must not lose XP or duplicate badges.
    const [res1, res2] = await Promise.all([
      agent.post(`/api/v1/sessions/${start1.sessionId}/submit`).set('x-csrf-token', csrfToken).send(payload1).expect(200),
      agent.post(`/api/v1/sessions/${start2.sessionId}/submit`).set('x-csrf-token', csrfToken).send(payload2).expect(200),
    ]);

    const expectedTotalXp = res1.body.xpEarned + res2.body.xpEarned;
    assert.ok(expectedTotalXp > 0);

    const updatedUser = await database.user.findUnique({ where: { id: student.id } });
    assert.equal(updatedUser.xp, expectedTotalXp);

    // Identical retry returns exact saved result; conflicting retry returns 409.
    const retryRes = await agent.post(`/api/v1/sessions/${start1.sessionId}/submit`).set('x-csrf-token', csrfToken).send(payload1).expect(200);
    assert.deepEqual(retryRes.body, res1.body);

    const conflictPayload = structuredClone(payload1);
    conflictPayload.events[0].char = conflictPayload.events[0].char === 'a' ? 'b' : 'a';
    await agent.post(`/api/v1/sessions/${start1.sessionId}/submit`).set('x-csrf-token', csrfToken).send(conflictPayload).expect(409);

    const xpEvents = await database.xpEvent.findMany({ where: { userId: student.id } });
    assert.equal(
      xpEvents.reduce((sum, e) => sum + e.amount, 0),
      expectedTotalXp,
    );

    const userBadges = await database.userBadge.findMany({
      where: { userId: student.id },
      include: { badge: true },
    });
    const firstSessionBadges = userBadges.filter((b) => b.badge.code === 'first_session');
    assert.equal(firstSessionBadges.length, 1);

    const summaryRes = await agent.get('/api/v1/gamification').expect(200);
    const summary = gamificationResponseSchema.parse(summaryRes.body);
    assert.equal(summary.xp, expectedTotalXp);
    assert.ok(summary.badges.some((b) => b.id === 'first_session' && b.earned === true));
  }));

test('placement earns no rewards, timed earns XP without mastery, and timezone change assigns localDate', async () =>
  withGamificationFixture(async ({ database, createStudent, loginStudent, advance, setTime }) => {
    const student = await createStudent({ timezone: 'America/New_York' });
    const { agent, csrfToken } = await loginStudent(student);

    // Placement earns 0 XP and 0 badges.
    const placementStart = (await agent.post('/api/v1/sessions').set('x-csrf-token', csrfToken).send({ mode: 'placement' }).expect(201)).body;
    const placementPayload = eventsFor(placementStart.text, 200);
    advance(placementPayload.finishTimeMs + 1000);
    const placementRes = await agent
      .post(`/api/v1/sessions/${placementStart.sessionId}/submit`)
      .set('x-csrf-token', csrfToken)
      .send(placementPayload)
      .expect(200);
    assert.equal(placementRes.body.xpEarned, 0);
    assert.deepEqual(placementRes.body.rewards, []);

    // Switch timezone to Tokyo (+09:00) and set UTC time to 23:30 (Dec 11 in Tokyo).
    await agent
      .patch('/api/v1/users/me')
      .set('x-csrf-token', csrfToken)
      .send({ timezone: 'Asia/Tokyo' })
      .expect(200);
    setTime(new Date('2026-12-10T23:30:00.000Z'));

    const timedStart = (await agent.post('/api/v1/sessions').set('x-csrf-token', csrfToken).send({ mode: 'timed', durationSeconds: 60 }).expect(201)).body;
    const timedPayload = {
      events: eventsFor(timedStart.text.slice(0, 60), 250).events,
      finishTimeMs: timedStart.rules.durationMs,
    };
    advance(timedStart.rules.durationMs + 1000);
    const timedRes = await agent
      .post(`/api/v1/sessions/${timedStart.sessionId}/submit`)
      .set('x-csrf-token', csrfToken)
      .send(timedPayload)
      .expect(200);

    assert.ok(timedRes.body.xpEarned > 0);
    assert.deepEqual(timedRes.body.masteredKeys, []);

    const activity = await database.dailyActivity.findUnique({
      where: { userId_localDate: { userId: student.id, localDate: '2026-12-11' } },
    });
    assert.ok(activity);
    assert.equal(activity.timezone, 'Asia/Tokyo');
  }));

test('legacy aggregate XP backfill is idempotent and preserves old completed results', async () =>
  withGamificationFixture(async ({ database, createStudent }) => {
    const legacyStudent = await createStudent({ xp: 750, level: 2, timezone: 'Africa/Cairo' });
    const oldSession = await database.typingSession.create({
      data: {
        userId: legacyStudent.id,
        mode: 'practice',
        text: 'fall flask sad',
        source: 'fallback',
        status: 'completed',
        rules: { scoringVersion: 'replay-v1' },
        settingsId: 'teammate-migration-v1',
        startedAt: new Date('2026-11-01T10:00:00.000Z'),
        expiresAt: new Date('2026-11-01T11:00:00.000Z'),
        completedAt: new Date('2026-11-01T10:01:00.000Z'),
        xpEarned: 750,
        payloadHash: 'legacy-hash',
        result: { sessionId: 'old', status: 'completed', xpEarned: 750, xp: 750, level: 2 },
      },
    });

    const first = await backfillLegacyXpEvents(database, new Date('2026-12-10T12:00:00.000Z'));
    assert.ok(first.backfilledCount >= 1);

    const second = await backfillLegacyXpEvents(database, new Date('2026-12-10T12:00:00.000Z'));
    assert.equal(second.backfilledCount, 0);

    const ledgerRow = await database.xpEvent.findUnique({
      where: {
        userId_eventKey: {
          userId: legacyStudent.id,
          eventKey: `legacy_backfill:${legacyStudent.id}`,
        },
      },
    });
    assert.equal(ledgerRow.amount, 750);
    assert.equal(ledgerRow.type, 'legacy_backfill');

    // Old completed result remains untouched, and get via session service returns it verbatim.
    const sessionService = createSessionService({ database });
    const replayedOld = await sessionService.submit(legacyStudent.id, oldSession.id, {
      events: [],
      finishTimeMs: 0,
    }).catch((err) => err);
    assert.equal(replayedOld.status, 409);
    const untouched = await database.typingSession.findUnique({ where: { id: oldSession.id } });
    assert.deepEqual(untouched.result, { sessionId: 'old', status: 'completed', xpEarned: 750, xp: 750, level: 2 });
  }));
