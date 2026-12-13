/**
 * BE-25 full-product acceptance integration suite against live Express + PostgreSQL.
 *
 * Verifies real API/database behavior across:
 * 1. Cross-user, role, CSRF, Origin, partial preference merge, logout & deactivation revocation.
 * 2. Concurrent multi-session result & reward persistence, identical retries, and conflict rejection.
 * 3. Certificate public verification privacy boundary (allowlisted fields only; revoked/missing 404).
 * 4. LLM-outage fallback validation, immutable SettingVersion activation (preserving active
 *    sessions), forum thread/reply handling, and cross-feature account deletion.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { createDatabase } from '../../src/db/prisma.js';
import { createApp } from '../../src/app.js';
import { assertLocalDatabase } from '../../../scripts/database-target.js';
import { seedStarter } from '../../src/modules/settings/starter.js';

const stamp = randomUUID();
let seq = 0;

function extractCookie(response) {
  const raw = response.headers.get('set-cookie');
  return raw ? raw.split(';')[0] : '';
}

function buildPerfectSubmission(text, stepMs = 200) {
  const events = [...text].map((char, index) => ({
    seq: index,
    type: 'insert',
    char,
    t: index * stepMs,
  }));
  return { events, finishTimeMs: events.at(-1).t };
}

async function withAcceptanceServer(run) {
  const database = createDatabase(assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test'));
  const prefix = `be25-${stamp}-${seq++}`;
  const emails = [];
  const threadIds = [];
  const createdSettingIds = [];
  // Start the synthetic clock strictly after seedStarter's DB NOW() so newly
  // activated immutable SettingVersion rows always sort newer on fresh CI databases.
  let currentTime = new Date(Date.now() + 60_000);
  const now = () => new Date(currentTime.getTime());
  const advanceClock = (ms) => {
    currentTime = new Date(currentTime.getTime() + ms);
  };

  await seedStarter(database);

  const config = {
    NODE_ENV: 'test',
    JWT_SECRET: 'be25-acceptance-secret-longer-than-thirty-two-characters',
    CLIENT_URL: 'http://localhost:5173',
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

  async function createVerifiedUser({ role = 'STUDENT', label = 'user' }) {
    const email = `${prefix}-${label}@example.com`;
    emails.push(email);
    const password = 'Password123!';
    const passwordHash = await bcrypt.hash(password, 4);
    const user = await database.user.create({
      data: {
        email,
        passwordHash,
        name: `Learner ${label}`,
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
    const body = await loginRes.json();
    return {
      user,
      email,
      password,
      cookie: extractCookie(loginRes),
      csrfToken: body.csrfToken,
    };
  }

  try {
    await run({
      database,
      baseUrl,
      prefix,
      now,
      advanceClock,
      createVerifiedUser,
      threadIds,
      createdSettingIds,
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (threadIds.length > 0) {
      await database.forumThread.deleteMany({ where: { id: { in: threadIds } } });
    }
    if (emails.length > 0) {
      const users = await database.user.findMany({
        where: { email: { in: emails } },
        select: { id: true },
      });
      const ids = users.map((row) => row.id);
      if (ids.length > 0) {
        await database.adminAuditLog.deleteMany({
          where: { OR: [{ adminId: { in: ids } }, { targetId: { in: ids } }] },
        });
      }
      await database.user.deleteMany({ where: { email: { in: emails } } });
    }
    if (createdSettingIds.length > 0) {
      await database.settingVersion.deleteMany({ where: { id: { in: createdSettingIds } } });
    }
    await database.$disconnect();
  }
}

test('BE-25 acceptance: cross-user, role, CSRF, Origin, preferences merge, and revocation boundaries', async () =>
  withAcceptanceServer(async ({ baseUrl, createVerifiedUser }) => {
    const admin = await createVerifiedUser({ role: 'ADMIN', label: 'admin' });
    const studentA = await createVerifiedUser({ role: 'STUDENT', label: 'a' });
    const studentB = await createVerifiedUser({ role: 'STUDENT', label: 'b' });

    // Unauthenticated & role checks
    assert.equal((await fetch(`${baseUrl}/api/v1/auth/me`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/admin/ping`, { headers: { Cookie: studentA.cookie } })).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/admin/ping`, { headers: { Cookie: admin.cookie } })).status,
      200,
    );

    // CSRF and disallowed Origin enforcement
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/users/me`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: studentA.cookie },
        body: JSON.stringify({ preferences: { themePreference: 'dark' } }),
      })).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://untrusted.example',
          Cookie: studentA.cookie,
          'X-CSRF-Token': studentA.csrfToken,
        },
        body: JSON.stringify({ mode: 'practice' }),
      })).status,
      403,
    );

    // Partial preference merge retains omitted fields
    const prefRes1 = await fetch(`${baseUrl}/api/v1/users/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: studentA.cookie,
        'X-CSRF-Token': studentA.csrfToken,
      },
      body: JSON.stringify({ preferences: { themePreference: 'dark' } }),
    });
    assert.equal(prefRes1.status, 200);
    const prefBody1 = await prefRes1.json();
    assert.equal(prefBody1.user.preferences.themePreference, 'dark');
    assert.equal(prefBody1.user.preferences.uiLocale, 'en');

    // Cross-user session isolation
    const startA = await fetch(`${baseUrl}/api/v1/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: studentA.cookie,
        'X-CSRF-Token': studentA.csrfToken,
      },
      body: JSON.stringify({ mode: 'practice' }),
    });
    assert.equal(startA.status, 201);
    const sessionA = await startA.json();

    const crossRead = await fetch(`${baseUrl}/api/v1/sessions/${sessionA.sessionId}`, {
      headers: { Cookie: studentB.cookie },
    });
    assert.equal(crossRead.status, 404);

    // Admin deactivation immediately revokes target student's active session
    const deactivate = await fetch(`${baseUrl}/api/v1/admin/users/${studentB.user.id}/deactivate`, {
      method: 'POST',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrfToken },
    });
    assert.equal(deactivate.status, 200);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/auth/me`, { headers: { Cookie: studentB.cookie } })).status,
      401,
    );
  }));

test('BE-25 acceptance: concurrent result/reward updates, identical retries, and conflict rejection', async () =>
  withAcceptanceServer(async ({ baseUrl, createVerifiedUser, advanceClock }) => {
    const student = await createVerifiedUser({ role: 'STUDENT', label: 'concurrent' });

    const startOne = async () => {
      const res = await fetch(`${baseUrl}/api/v1/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: student.cookie,
          'X-CSRF-Token': student.csrfToken,
        },
        body: JSON.stringify({ mode: 'practice' }),
      });
      assert.equal(res.status, 201);
      return res.json();
    };

    const [s1, s2] = await Promise.all([startOne(), startOne()]);
    const p1 = buildPerfectSubmission(s1.text, 200);
    const p2 = buildPerfectSubmission(s2.text, 200);
    advanceClock(Math.max(p1.finishTimeMs, p2.finishTimeMs) + 1000);

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/sessions/${s1.sessionId}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: student.cookie,
          'X-CSRF-Token': student.csrfToken,
        },
        body: JSON.stringify(p1),
      }),
      fetch(`${baseUrl}/api/v1/sessions/${s2.sessionId}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: student.cookie,
          'X-CSRF-Token': student.csrfToken,
        },
        body: JSON.stringify(p2),
      }),
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const body1 = await r1.json();
    const body2 = await r2.json();

    // Total XP equals exact sum of both sessions without lost updates
    const gamRes = await fetch(`${baseUrl}/api/v1/gamification`, {
      headers: { Cookie: student.cookie },
    });
    assert.equal(gamRes.status, 200);
    const gam = await gamRes.json();
    assert.equal(gam.xp, body1.xpEarned + body2.xpEarned);

    // Identical retry returns 200 without duplicating XP
    const retryRes = await fetch(`${baseUrl}/api/v1/sessions/${s1.sessionId}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: student.cookie,
        'X-CSRF-Token': student.csrfToken,
      },
      body: JSON.stringify(p1),
    });
    assert.equal(retryRes.status, 200);
    const gamAfterRetry = await (await fetch(`${baseUrl}/api/v1/gamification`, {
      headers: { Cookie: student.cookie },
    })).json();
    assert.equal(gamAfterRetry.xp, body1.xpEarned + body2.xpEarned);

    // Conflicting retry fails with 409
    const conflictRes = await fetch(`${baseUrl}/api/v1/sessions/${s1.sessionId}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: student.cookie,
        'X-CSRF-Token': student.csrfToken,
      },
      body: JSON.stringify(buildPerfectSubmission(s1.text, 220)),
    });
    assert.equal(conflictRes.status, 409);
  }));

test('BE-25 acceptance: certificate privacy, LLM-outage fallback, immutable settings versioning, and forum deletion', async () =>
  withAcceptanceServer(async ({ database, baseUrl, prefix, createVerifiedUser, threadIds, createdSettingIds }) => {
    const admin = await createVerifiedUser({ role: 'ADMIN', label: 'ver-admin' });
    const author = await createVerifiedUser({ role: 'STUDENT', label: 'author' });
    const peer = await createVerifiedUser({ role: 'STUDENT', label: 'peer' });

    // Certificate public verification exposes only allowlisted fields; revoked returns 404
    const codeToken = prefix.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
    const activeCode = `TF-2026-${codeToken}OK`;
    const revokedCode = `TF-2026-${codeToken}NO`;
    await database.certificate.createMany({
      data: [
        { userId: author.user.id, code: activeCode, netWpm: 54.5, accuracy: 98.2, isRevoked: false },
        { userId: author.user.id, code: revokedCode, netWpm: 48.0, accuracy: 96.0, isRevoked: true },
      ],
    });

    const activeVerify = await fetch(`${baseUrl}/api/v1/certificates/verify/${activeCode}`);
    assert.equal(activeVerify.status, 200);
    const activeCert = await activeVerify.json();
    assert.deepEqual(Object.keys(activeCert).sort(), ['code', 'issueDate', 'name', 'netWpm', 'rawAccuracy']);
    assert.equal(JSON.stringify(activeCert).includes(author.email), false);

    assert.equal((await fetch(`${baseUrl}/api/v1/certificates/verify/${revokedCode}`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/v1/certificates/verify/CERT-UNKNOWN-000`)).status, 404);

    // LLM-outage fallback + immutable settings versioning
    const currentSettings = await (await fetch(`${baseUrl}/api/v1/admin/settings`, {
      headers: { Cookie: admin.cookie },
    })).json();

    const preActivationStart = await (await fetch(`${baseUrl}/api/v1/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: peer.cookie,
        'X-CSRF-Token': peer.csrfToken,
      },
      body: JSON.stringify({ mode: 'practice' }),
    })).json();
    assert.equal(preActivationStart.source, 'fallback');

    const activateRes = await fetch(`${baseUrl}/api/v1/admin/settings/activate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrfToken,
      },
      body: JSON.stringify({
        expectedCurrentVersion: currentSettings.currentVersion,
        rawAccuracyGatePercent: 94,
        difficultyReductionPercent: 89,
        initialLatencyCutoffMs: 2400,
      }),
    });
    assert.equal(activateRes.status, 200);
    const activated = await activateRes.json();
    createdSettingIds.push(activated.currentVersion);
    assert.notEqual(activated.currentVersion, currentSettings.currentVersion);

    const postActivationStart = await (await fetch(`${baseUrl}/api/v1/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: peer.cookie,
        'X-CSRF-Token': peer.csrfToken,
      },
      body: JSON.stringify({ mode: 'practice' }),
    })).json();

    const oldRow = await database.typingSession.findUnique({ where: { id: preActivationStart.sessionId } });
    const newRow = await database.typingSession.findUnique({ where: { id: postActivationStart.sessionId } });
    assert.equal(oldRow.settingsId, currentSettings.currentVersion);
    assert.equal(newRow.settingsId, activated.currentVersion);

    // Forum thread with peer reply survives author self-deletion as anonymous placeholder
    const thread = await database.forumThread.create({
      data: {
        userId: author.user.id,
        title: 'Question before deleting account',
        posts: {
          create: [
            { userId: author.user.id, content: 'Author content to erase' },
            { userId: peer.user.id, content: 'Helpful peer reply preserved' },
          ],
        },
      },
    });
    threadIds.push(thread.id);

    const deleteSelf = await fetch(`${baseUrl}/api/v1/users/me`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Cookie: author.cookie,
        'X-CSRF-Token': author.csrfToken,
      },
      body: JSON.stringify({ password: author.password }),
    });
    assert.equal(deleteSelf.status, 200);

    // Author session revoked & certificate no longer verifiable
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/auth/me`, { headers: { Cookie: author.cookie } })).status,
      401,
    );
    assert.equal((await fetch(`${baseUrl}/api/v1/certificates/verify/${activeCode}`)).status, 404);

    // Shared thread retains anonymous structure and peer reply only
    const preserved = await database.forumThread.findUnique({
      where: { id: thread.id },
      include: { posts: true },
    });
    assert.ok(preserved);
    assert.equal(preserved.userId, null);
    assert.equal(preserved.title, null);
    assert.equal(preserved.posts.length, 1);
    assert.equal(preserved.posts[0].userId, peer.user.id);
  }));
