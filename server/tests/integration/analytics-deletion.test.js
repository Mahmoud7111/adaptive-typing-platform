/**
 * PostgreSQL integration tests for BE-22:
 * 1. Protected GET /api/v1/admin/analytics with known fixtures, explicit
 *    windows/denominators, mode separation, and zero raw-log exposure.
 * 2. Cross-feature account deletion (tokens, sessions, skill/course/reward
 *    rows, forum placeholder preservation, certificate unavailability,
 *    GenerationAttempt unlinking, AdminAuditLog pseudonymization, and
 *    out-of-transaction recoverable artifact cleanup).
 * 3. Raw-log expiry retaining payloadHash so identical retries return the
 *    existing official result and conflicting retries fail with 409.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, stat, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcrypt';
import { createDatabase } from '../../src/db/prisma.js';
import { createApp } from '../../src/app.js';
import { assertLocalDatabase } from '../../../scripts/database-target.js';
import { seedStarter } from '../../src/modules/settings/starter.js';
import { purgeKeystrokeLogs } from '../../src/jobs/purgeKeystrokeLogs.js';
import { pseudonymizeDeletedUserId } from '../../src/modules/admin/audit.js';

const stamp = randomUUID();
let seq = 0;

function extractCookie(response) {
  const raw = response.headers.get('set-cookie');
  if (!raw) return '';
  return raw.split(';')[0];
}

function buildPerfectEvents(text, stepMs = 200) {
  const events = [...text].map((char, seq) => ({
    seq,
    type: 'insert',
    char,
    t: seq * stepMs,
  }));
  return { events, finishTimeMs: events.at(-1).t };
}

async function withServer(run, { initialNow = new Date('2026-12-13T12:00:00.000Z'), artifactDir = null } = {}) {
  const database = createDatabase(assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test'));
  const prefix = `be22-${stamp}-${seq++}`;
  const emails = [];
  const threadIds = [];
  const courseIds = [];
  const jobNames = [];
  let currentTime = new Date(initialNow.getTime());
  const now = () => new Date(currentTime.getTime());
  const advanceClock = (ms) => {
    currentTime = new Date(currentTime.getTime() + ms);
  };

  await seedStarter(database);

  const config = {
    NODE_ENV: 'test',
    JWT_SECRET: 'be22-integration-secret-longer-than-thirty-two-chars',
    CLIENT_URL: 'http://localhost:5173',
    ...(artifactDir ? { ARTIFACT_DIR: artifactDir } : {}),
  };
  const app = createApp({
    database,
    clientUrl: config.CLIENT_URL,
    config,
    sendMail: async () => {},
    now,
  });

  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function createVerifiedUser({ role = 'STUDENT', label = 'u' }) {
    const email = `${prefix}-${label}@example.com`;
    emails.push(email);
    const password = 'Password123!';
    const passwordHash = await bcrypt.hash(password, 4);
    const user = await database.user.create({
      data: {
        email,
        passwordHash,
        name: `${prefix}-${label}`,
        role,
        isActive: true,
        emailVerifiedAt: now(),
      },
    });

    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    return {
      user,
      email,
      password,
      cookie: extractCookie(loginRes),
      csrfToken: loginBody.csrfToken,
    };
  }

  try {
    await run({
      database,
      baseUrl,
      prefix,
      createVerifiedUser,
      advanceClock,
      threadIds,
      courseIds,
      jobNames,
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (threadIds.length > 0) {
      await database.forumThread.deleteMany({ where: { id: { in: threadIds } } });
    }
    if (courseIds.length > 0) {
      await database.courseEnrollment.deleteMany({ where: { courseId: { in: courseIds } } });
      await database.courseVersion.deleteMany({ where: { courseId: { in: courseIds } } });
      await database.course.deleteMany({ where: { id: { in: courseIds } } });
    }
    if (jobNames.length > 0) {
      await database.jobRun.deleteMany({ where: { jobName: { in: jobNames } } });
    }
    if (emails.length > 0) {
      const users = await database.user.findMany({
        where: { email: { in: emails } },
        select: { id: true },
      });
      const ids = users.map((u) => u.id);
      if (ids.length > 0) {
        await database.adminAuditLog.deleteMany({
          where: { OR: [{ adminId: { in: ids } }, { targetId: { in: ids } }] },
        });
      }
      await database.user.deleteMany({ where: { email: { in: emails } } });
    }
    await database.$disconnect();
  }
}

test('GET /api/v1/admin/analytics enforces ADMIN role and returns accurate fixture aggregates without raw logs', async () =>
  withServer(async ({ database, baseUrl, createVerifiedUser }) => {
    const admin = await createVerifiedUser({ role: 'ADMIN', label: 'admin' });
    const student = await createVerifiedUser({ role: 'STUDENT', label: 'student' });

    // Unauthenticated -> 401; Student -> 403
    const unauth = await fetch(`${baseUrl}/api/v1/admin/analytics?window=7d`);
    assert.equal(unauth.status, 401);

    const forbidden = await fetch(`${baseUrl}/api/v1/admin/analytics?window=7d`, {
      headers: { Cookie: student.cookie },
    });
    assert.equal(forbidden.status, 403);

    const settings = await database.settingVersion.findFirst({ orderBy: { createdAt: 'desc' } });
    const nowInstant = new Date('2026-12-13T12:00:00.000Z');
    const inWindow = new Date('2026-12-11T12:00:00.000Z');
    const outside7d = new Date('2026-11-25T12:00:00.000Z');

    const session1 = await database.typingSession.create({
      data: {
        userId: student.user.id,
        mode: 'practice',
        text: 'asdf jkl',
        source: 'llm',
        status: 'completed',
        rules: { mode: 'practice' },
        settingsId: settings.id,
        startedAt: inWindow,
        expiresAt: new Date(inWindow.getTime() + 3600_000),
        completedAt: new Date(inWindow.getTime() + 10_000),
        durationMs: 10_000,
        grossWpm: 45,
        netWpm: 42,
        rawAccuracy: 95,
        finalAccuracy: 99,
        result: {
          problemKeys: [{ key: 'f', errors: 2, attempts: 10 }],
        },
        log: {
          create: {
            events: [{ seq: 0, type: 'insert', char: 'a', t: 0 }],
            expiresAt: new Date(nowInstant.getTime() + 30 * 86_400_000),
          },
        },
      },
    });

    await database.typingSession.create({
      data: {
        userId: student.user.id,
        mode: 'timed',
        text: 'asdf jkl asdf',
        source: 'fallback',
        status: 'completed',
        rules: { mode: 'timed' },
        settingsId: settings.id,
        startedAt: inWindow,
        expiresAt: new Date(inWindow.getTime() + 3600_000),
        completedAt: new Date(inWindow.getTime() + 60_000),
        durationMs: 60_000,
        grossWpm: 55,
        netWpm: 52,
        rawAccuracy: 97,
        finalAccuracy: 98,
        result: {
          problemKeys: [{ key: 'f', errors: 1, attempts: 20 }],
        },
      },
    });

    // Session outside 7d window (included in 30d)
    await database.typingSession.create({
      data: {
        userId: student.user.id,
        mode: 'practice',
        text: 'asdf',
        source: 'fallback',
        status: 'abandoned',
        rules: { mode: 'practice' },
        settingsId: settings.id,
        startedAt: outside7d,
        expiresAt: new Date(outside7d.getTime() + 3600_000),
      },
    });

    const res7d = await fetch(`${baseUrl}/api/v1/admin/analytics?window=7d`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(res7d.status, 200);
    const body7d = await res7d.json();
    const rawJson = JSON.stringify(body7d);

    assert.equal(body7d.window, '7d');
    assert.ok(body7d.activeUsers.count >= 1);
    assert.ok(body7d.sessions.total >= 2);
    assert.ok(body7d.speedByMode.some((row) => row.mode === 'practice'));
    assert.ok(body7d.speedByMode.some((row) => row.mode === 'timed'));
    assert.ok(body7d.problemKeys.some((row) => row.key === 'f' && row.errorCount >= 3));
    assert.equal(rawJson.includes('"events"'), false);
    assert.equal(rawJson.includes(student.email), false);
    assert.equal(rawJson.includes(session1.id), false);
  }));

test('account deletion removes full user graph, preserves shared forum placeholder, pseudonymizes audits, and cleans artifacts', async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'typeflow-be22-int-'));
  try {
    await withServer(
      async ({ database, baseUrl, prefix, createVerifiedUser, threadIds }) => {
        const admin = await createVerifiedUser({ role: 'ADMIN', label: 'admin' });
        const victim = await createVerifiedUser({ role: 'STUDENT', label: 'victim' });
        const peer = await createVerifiedUser({ role: 'STUDENT', label: 'peer' });

        const settings = await database.settingVersion.findFirst({ orderBy: { createdAt: 'desc' } });
        const nowInstant = new Date('2026-12-13T12:00:00.000Z');
        const certCode = `CERT-${prefix.slice(-8).toUpperCase()}-1`;

        // Seed victim records across features
        const session = await database.typingSession.create({
          data: {
            userId: victim.user.id,
            mode: 'practice',
            text: 'asdf',
            source: 'fallback',
            status: 'completed',
            rules: { mode: 'practice' },
            settingsId: settings.id,
            startedAt: nowInstant,
            expiresAt: new Date(nowInstant.getTime() + 3600_000),
            completedAt: nowInstant,
            payloadHash: 'hash-victim-1',
            log: {
              create: {
                events: [{ seq: 0, type: 'insert', char: 'a', t: 0 }],
                expiresAt: new Date(nowInstant.getTime() + 86_400_000),
              },
            },
          },
        });

        await database.certificate.create({
          data: {
            userId: victim.user.id,
            sessionId: session.id,
            code: certCode,
            netWpm: 45,
            accuracy: 97,
          },
        });

        const genAttempt = await database.generationAttempt.create({
          data: {
            userId: victim.user.id,
            sessionId: session.id,
            cacheKey: `${prefix}-cache-key`,
            provider: 'fallback',
            outcome: 'fallback',
            durationMs: 12,
            relaxations: [],
          },
        });

        await database.adminAuditLog.create({
          data: {
            adminId: admin.user.id,
            action: 'USER_SESSIONS_REVOKED',
            targetType: 'User',
            targetId: victim.user.id,
            details: { email: victim.email, revokedSessions: 1 },
          },
        });

        // Solo forum thread (should be deleted) + shared thread (should keep anonymous placeholder & peer post)
        const soloThread = await database.forumThread.create({
          data: {
            userId: victim.user.id,
            title: 'Solo thread by deleted user',
            posts: {
              create: [{ userId: victim.user.id, content: 'Solo body' }],
            },
          },
        });
        threadIds.push(soloThread.id);

        const sharedThread = await database.forumThread.create({
          data: {
            userId: victim.user.id,
            title: 'Shared thread title to clear',
            posts: {
              create: [
                { userId: victim.user.id, content: 'Victim post to remove' },
                { userId: peer.user.id, content: 'Peer reply must survive' },
              ],
            },
          },
        });
        threadIds.push(sharedThread.id);

        // Create local PDF artifact to verify out-of-transaction cleanup
        const certDir = path.join(tempRoot, 'certificates');
        await mkdir(certDir, { recursive: true });
        const pdfPath = path.join(certDir, `${certCode}.pdf`);
        await writeFile(pdfPath, '%PDF-1.4 victim-cert');

        // Delete victim via protected admin route
        const delRes = await fetch(`${baseUrl}/api/v1/admin/users/${victim.user.id}`, {
          method: 'DELETE',
          headers: {
            Cookie: admin.cookie,
            'X-CSRF-Token': admin.csrfToken,
          },
        });
        assert.equal(delRes.status, 200);

        // Victim session immediately revoked (401)
        const meAfterDelete = await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { Cookie: victim.cookie },
        });
        assert.equal(meAfterDelete.status, 401);

        // Certificate verification reports 404 without personal data
        const certVerify = await fetch(`${baseUrl}/api/v1/certificates/verify/${certCode}`);
        assert.equal(certVerify.status, 404);

        // Solo thread deleted; shared thread anonymized with peer reply intact
        assert.equal(await database.forumThread.findUnique({ where: { id: soloThread.id } }), null);
        const remainingShared = await database.forumThread.findUnique({
          where: { id: sharedThread.id },
          include: { posts: true },
        });
        assert.ok(remainingShared);
        assert.equal(remainingShared.userId, null);
        assert.equal(remainingShared.title, null);
        assert.equal(remainingShared.posts.length, 1);
        assert.equal(remainingShared.posts[0].userId, peer.user.id);
        assert.equal(remainingShared.posts[0].content, 'Peer reply must survive');

        // GenerationAttempt unlinked from deleted user/session
        const updatedAttempt = await database.generationAttempt.findUnique({
          where: { id: genAttempt.id },
        });
        assert.equal(updatedAttempt.userId, null);
        assert.equal(updatedAttempt.sessionId, null);

        // Audit records pseudonymized with zero raw UUID or email
        const pseudonym = pseudonymizeDeletedUserId(victim.user.id);
        const rawAuditRows = await database.adminAuditLog.findMany({
          where: { targetId: victim.user.id },
        });
        assert.equal(rawAuditRows.length, 0);

        const pseudoAuditRows = await database.adminAuditLog.findMany({
          where: { targetId: pseudonym },
        });
        assert.ok(pseudoAuditRows.length >= 2);
        for (const row of pseudoAuditRows) {
          assert.equal(row.details?.email, undefined);
          assert.equal(row.details?.pseudonymized, true);
        }

        // Local PDF artifact removed outside transaction
        await assert.rejects(() => stat(pdfPath));
      },
      { artifactDir: tempRoot },
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test('raw-log expiry deletes KeystrokeLog while keeping payloadHash for safe idempotent retries', async () =>
  withServer(async ({ database, baseUrl, createVerifiedUser, advanceClock }) => {
    const student = await createVerifiedUser({ role: 'STUDENT', label: 'retry' });

    const startRes = await fetch(`${baseUrl}/api/v1/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: student.cookie,
        'X-CSRF-Token': student.csrfToken,
      },
      body: JSON.stringify({ mode: 'practice' }),
    });
    assert.equal(startRes.status, 201);
    const started = await startRes.json();
    const payload = buildPerfectEvents(started.text);

    // Advance server clock so wall-clock duration matches the submitted typing events.
    advanceClock(payload.finishTimeMs + 500);

    const submitRes = await fetch(`${baseUrl}/api/v1/sessions/${started.sessionId}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: student.cookie,
        'X-CSRF-Token': student.csrfToken,
      },
      body: JSON.stringify(payload),
    });
    assert.equal(submitRes.status, 200);
    const firstResult = await submitRes.json();

    // Expire raw keystroke log and run retention purge
    await database.keystrokeLog.update({
      where: { sessionId: started.sessionId },
      data: { expiresAt: new Date('2026-11-01T00:00:00.000Z') },
    });
    const purgeResult = await purgeKeystrokeLogs(database, new Date('2026-12-13T12:00:00.000Z'));
    assert.ok(purgeResult.deletedLogsCount >= 1);

    const logAfterPurge = await database.keystrokeLog.findUnique({
      where: { sessionId: started.sessionId },
    });
    assert.equal(logAfterPurge, null);

    const retainedSession = await database.typingSession.findUnique({
      where: { id: started.sessionId },
    });
    assert.ok(retainedSession.payloadHash);

    // Identical retry after raw-log expiry still returns the existing official result
    const retryRes = await fetch(`${baseUrl}/api/v1/sessions/${started.sessionId}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: student.cookie,
        'X-CSRF-Token': student.csrfToken,
      },
      body: JSON.stringify(payload),
    });
    assert.equal(retryRes.status, 200);
    const retryResult = await retryRes.json();
    assert.equal(retryResult.sessionId, firstResult.sessionId);
    assert.equal(retryResult.xpEarned, firstResult.xpEarned);

    // Conflicting retry after raw-log expiry is still rejected with 409
    const conflictingPayload = buildPerfectEvents(started.text, 220);
    const conflictRes = await fetch(`${baseUrl}/api/v1/sessions/${started.sessionId}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: student.cookie,
        'X-CSRF-Token': student.csrfToken,
      },
      body: JSON.stringify(conflictingPayload),
    });
    assert.equal(conflictRes.status, 409);
  }));
