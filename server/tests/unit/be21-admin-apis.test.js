/**
 * Unit and HTTP-layer tests for BE-21:
 * Protected admin user management, shared content validation/activation,
 * immutable learning settings activation, CSRF/role/origin denials,
 * last-admin concurrency races, active-assignment policy isolation,
 * and minimal secret-free audit records (SYS-41–43, SYS-45, SYS-48).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { createApp } from '../../src/app.js';
import { csrfToken } from '../../src/modules/auth/tokens.js';
import {
  clearContentCache,
  getValidatedContent,
} from '../../src/modules/generation/content.js';
import { createSessionService } from '../../src/modules/sessions/service.js';
import { sanitizeAuditDetails } from '../../src/modules/admin/audit.js';

const STARTER_PRACTICE_POLICY = {
  accuracyGate: 95,
  alpha: 0.2,
  masteryAccuracy: 97,
  masteryAttempts: 30,
  masteryLatencySamples: 30,
  masterySessions: 2,
  latencyCutoffMs: 2000,
  maxKeystrokes: 5000,
  maxWpm: 250,
  clockToleranceMs: 3000,
  minimumRewardMs: 1000,
  xpPerLevel: 500,
  xpFormula: 'floor(finalCorrect * rawAccuracy / 100)',
  logRetentionDays: 30,
  sessionExpiryMs: 3600000,
};

const TEST_SECRET = 'be21-test-jwt-secret-must-be-at-least-32-chars!!';
const CLIENT_URL = 'http://localhost:5173';

/**
 * In-memory Prisma-compatible test double supporting transactions, advisory locks,
 * users, auth sessions, forum threads/posts, setting versions, content tables,
 * typing sessions, and admin audit logs.
 */
function createAdminTestDb({ seedUsers = [], seedAuthSessions = [] } = {}) {
  const users = new Map(
    seedUsers.map((user) => [
      user.id,
      { emailVerifiedAt: new Date('2026-01-01T00:00:00.000Z'), ...user },
    ]),
  );
  const authSessions = new Map(seedAuthSessions.map((session) => [session.id, { ...session }]));
  const settingVersions = new Map([
    [
      'teammate-migration-v1',
      {
        id: 'teammate-migration-v1',
        values: { ...STARTER_PRACTICE_POLICY },
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ],
  ]);
  const keyGroups = new Map([
    [1, { id: 1, name: 'Home Row', keys: 'asdfjkl;', prerequisiteId: null, isActive: true }],
  ]);
  const keyStats = new Map();
  const typingSessions = new Map();
  const auditLogs = [];
  const themes = new Map();
  const words = new Map();
  const blockedWords = new Set();
  const forumThreads = new Map();
  const forumPosts = new Map();
  let lockChain = Promise.resolve();

  function matchesWhere(record, where = {}) {
    if (!where) {
      return true;
    }
    if (where.OR) {
      return where.OR.some((clause) => matchesWhere(record, clause));
    }
    for (const [field, condition] of Object.entries(where)) {
      const value = record[field];
      if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
        if (condition.not !== undefined && value === condition.not) {
          return false;
        }
        if (condition.notIn !== undefined && condition.notIn.includes(value)) {
          return false;
        }
        if (condition.contains !== undefined) {
          const needle = String(condition.contains).toLowerCase();
          const haystack = String(value ?? '').toLowerCase();
          if (!haystack.includes(needle)) {
            return false;
          }
        }
      } else if (value !== condition) {
        return false;
      }
    }
    return true;
  }

  const db = {
    auditLogs,
    users,
    authSessions,
    settingVersions,
    typingSessions,
    keyGroups,
    themes,
    words,
    blockedWords,

    async $queryRaw() {
      return [{ '?column?': 1 }];
    },

    async $executeRaw() {
      return 1;
    },

    async $transaction(fn) {
      // Serialize transactions so advisory-lock concurrency tests behave deterministically.
      let release;
      const next = new Promise((resolve) => {
        release = resolve;
      });
      const prev = lockChain;
      lockChain = prev.then(() => next);
      await prev;
      try {
        return await fn(db);
      } finally {
        release();
      }
    },

    user: {
      async findUnique({ where }) {
        if (where.id) {
          return users.get(where.id) ?? null;
        }
        if (where.email) {
          return [...users.values()].find((user) => user.email === where.email) ?? null;
        }
        return null;
      },
      async findMany({ where, skip = 0, take = 50, select } = {}) {
        const list = [...users.values()]
          .filter((user) => matchesWhere(user, where))
          .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0))
          .slice(skip, skip + take);
        if (!select) {
          return list;
        }
        return list.map((user) => {
          const picked = {};
          for (const key of Object.keys(select)) {
            if (select[key]) {
              picked[key] = user[key];
            }
          }
          return picked;
        });
      },
      async count({ where } = {}) {
        return [...users.values()].filter((user) => matchesWhere(user, where)).length;
      },
      async create({ data }) {
        const duplicate = [...users.values()].find((user) => user.email === data.email);
        if (duplicate) {
          const error = new Error('Unique constraint failed');
          error.code = 'P2002';
          throw error;
        }
        const row = {
          id: data.id ?? crypto.randomUUID(),
          createdAt: new Date('2026-06-01T00:00:00.000Z'),
          timezone: 'UTC',
          targetWpm: 40,
          dailyGoalMinutes: 10,
          largeText: false,
          reducedPressure: false,
          themePreference: 'system',
          uiLocale: 'en',
          placementDone: false,
          xp: 0,
          level: 1,
          streak: 0,
          ...data,
        };
        users.set(row.id, row);
        return { ...row };
      },
      async update({ where, data }) {
        const existing = users.get(where.id);
        if (!existing) {
          return null;
        }
        const updated = { ...existing, ...data };
        users.set(where.id, updated);
        return { ...updated };
      },
      async delete({ where }) {
        const existing = users.get(where.id);
        users.delete(where.id);
        return existing ?? null;
      },
    },

    authSession: {
      async findUnique({ where }) {
        const session = authSessions.get(where.id);
        if (!session) {
          return null;
        }
        return {
          ...session,
          user: users.get(session.userId) ?? null,
        };
      },
      async updateMany({ where, data }) {
        let count = 0;
        for (const [id, session] of authSessions.entries()) {
          if (matchesWhere(session, where)) {
            authSessions.set(id, { ...session, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },

    forumThread: {
      async findMany({ where }) {
        return [...forumThreads.values()].filter((thread) => matchesWhere(thread, where));
      },
      async update({ where, data }) {
        const existing = forumThreads.get(where.id);
        if (existing) {
          forumThreads.set(where.id, { ...existing, ...data });
        }
      },
      async delete({ where }) {
        forumThreads.delete(where.id);
      },
    },

    forumPost: {
      async deleteMany({ where }) {
        for (const [id, post] of forumPosts.entries()) {
          if (matchesWhere(post, where)) {
            forumPosts.delete(id);
          }
        }
        return { count: 0 };
      },
    },

    settingVersion: {
      async findFirst() {
        const ordered = [...settingVersions.values()].sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
        );
        return ordered[0] ?? null;
      },
      async findUnique({ where }) {
        return settingVersions.get(where.id) ?? null;
      },
      async create({ data }) {
        const row = {
          id: data.id,
          values: { ...data.values },
          createdAt: data.createdAt ?? new Date(),
        };
        settingVersions.set(row.id, row);
        return row;
      },
    },

    keyGroup: {
      async findMany({ where } = {}) {
        return [...keyGroups.values()].filter((group) => matchesWhere(group, where));
      },
      async upsert({ where, update, create }) {
        const existing = keyGroups.get(where.id);
        const row = existing ? { ...existing, ...update } : { ...create };
        keyGroups.set(row.id, row);
        return row;
      },
      async updateMany({ where, data }) {
        let count = 0;
        for (const [id, group] of keyGroups.entries()) {
          if (matchesWhere(group, where)) {
            keyGroups.set(id, { ...group, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },

    theme: {
      async upsert({ where, update, create }) {
        const existing = themes.get(where.name);
        const row = existing
          ? { ...existing, ...update }
          : { id: themes.size + 1, ...create };
        themes.set(where.name, row);
        return row;
      },
    },

    word: {
      async upsert({ where, update, create }) {
        const existing = words.get(where.word);
        const row = existing
          ? { ...existing, ...update }
          : { id: words.size + 1, ...create };
        words.set(where.word, row);
        return row;
      },
    },

    blockedWord: {
      async deleteMany() {
        blockedWords.clear();
        return { count: 0 };
      },
      async createMany({ data }) {
        for (const entry of data) {
          blockedWords.add(entry.word);
        }
        return { count: data.length };
      },
    },

    keyStat: {
      async findMany({ where }) {
        return [...keyStats.values()].filter((stat) => stat.userId === where.userId);
      },
      async createMany({ data }) {
        for (const entry of data) {
          keyStats.set(`${entry.userId}:${entry.key}`, {
            attempts: 0,
            latencySamples: 0,
            sessions: 0,
            reviewStage: 0,
            ...entry,
          });
        }
        return { count: data.length };
      },
    },

    typingSession: {
      async findFirst({ where }) {
        return (
          [...typingSessions.values()].find((session) => matchesWhere(session, where)) ??
          null
        );
      },
      async findUnique({ where }) {
        return typingSessions.get(where.id) ?? null;
      },
      async create({ data }) {
        const row = {
          id: data.id ?? crypto.randomUUID(),
          startedAt: new Date('2026-06-01T12:00:00.000Z'),
          ...data,
        };
        typingSessions.set(row.id, row);
        return { ...row };
      },
    },

    adminAuditLog: {
      async create({ data }) {
        const row = { id: crypto.randomUUID(), ...data };
        auditLogs.push(row);
        return row;
      },
    },
  };

  return db;
}

/** Starts an ephemeral local HTTP server for an Express app and closes it after `fn`. */
async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/** Signs a valid session cookie and matching CSRF token for a seeded auth session. */
function makeAuthHeaders(sessionId, userId, { includeCsrf = true, origin = CLIENT_URL } = {}) {
  const cookieJwt = jwt.sign({ jti: sessionId, sub: userId }, TEST_SECRET, {
    algorithm: 'HS256',
    issuer: 'typeflow',
    audience: 'typeflow-client',
    expiresIn: '1h',
  });
  const headers = {
    Cookie: `token=${cookieJwt}`,
    'Content-Type': 'application/json',
  };
  if (includeCsrf) {
    headers['X-CSRF-Token'] = csrfToken(sessionId, TEST_SECRET);
  }
  if (origin) {
    headers.Origin = origin;
  }
  return headers;
}

test('BE-21 denies unauthenticated, non-admin, fake-header, missing-CSRF, and bad-origin admin requests', async () => {
  const adminId = crypto.randomUUID();
  const studentId = crypto.randomUUID();
  const adminSessionId = crypto.randomUUID();
  const studentSessionId = crypto.randomUUID();
  const future = new Date(Date.now() + 3600_000);

  const db = createAdminTestDb({
    seedUsers: [
      { id: adminId, email: 'admin@example.test', name: 'Root Admin', role: 'ADMIN', isActive: true, passwordHash: 'hash' },
      { id: studentId, email: 'student@example.test', name: 'Learner One', role: 'STUDENT', isActive: true, passwordHash: 'hash' },
    ],
    seedAuthSessions: [
      { id: adminSessionId, userId: adminId, expiresAt: future, revokedAt: null },
      { id: studentSessionId, userId: studentId, expiresAt: future, revokedAt: null },
    ],
  });

  const app = createApp({
    database: db,
    clientUrl: CLIENT_URL,
    config: { NODE_ENV: 'test', JWT_SECRET: TEST_SECRET },
    sendMail: async () => {},
  });

  await withServer(app, async (baseUrl) => {
    // 1. Unauthenticated request with fake X-Admin header is rejected with 401.
    const fakeHeaderRes = await fetch(`${baseUrl}/api/v1/admin/users`, {
      headers: { 'X-Admin': 'true', 'X-User-Role': 'ADMIN' },
    });
    assert.equal(fakeHeaderRes.status, 401);

    // 2. Authenticated student cannot access admin endpoints (403 FORBIDDEN).
    const studentRes = await fetch(`${baseUrl}/api/v1/admin/users`, {
      headers: makeAuthHeaders(studentSessionId, studentId),
    });
    assert.equal(studentRes.status, 403);
    const studentBody = await studentRes.json();
    assert.equal(studentBody.error.code, 'FORBIDDEN');

    // 3. Authenticated admin write without CSRF token is denied (403 CSRF_FAILED).
    const noCsrfRes = await fetch(`${baseUrl}/api/v1/admin/users/${studentId}/deactivate`, {
      method: 'POST',
      headers: makeAuthHeaders(adminSessionId, adminId, { includeCsrf: false }),
    });
    assert.equal(noCsrfRes.status, 403);
    const noCsrfBody = await noCsrfRes.json();
    assert.equal(noCsrfBody.error.code, 'CSRF_FAILED');

    // 4. Disallowed Origin on state-changing admin write is denied (403 ORIGIN_FORBIDDEN).
    const badOriginRes = await fetch(`${baseUrl}/api/v1/admin/users/${studentId}/deactivate`, {
      method: 'POST',
      headers: makeAuthHeaders(adminSessionId, adminId, { origin: 'https://evil.example' }),
    });
    assert.equal(badOriginRes.status, 403);
    const badOriginBody = await badOriginRes.json();
    assert.equal(badOriginBody.error.code, 'ORIGIN_FORBIDDEN');

    // 5. Existing /admin/ping probe remains intact for valid admins.
    const pingRes = await fetch(`${baseUrl}/api/v1/admin/ping`, {
      headers: makeAuthHeaders(adminSessionId, adminId),
    });
    assert.equal(pingRes.status, 200);
    assert.deepEqual(await pingRes.json(), { message: 'Welcome, admin' });
  });
});

test('BE-21 admin user management supports pagination, admin creation, revocation, deletion, and last-admin races', async () => {
  const admin1Id = crypto.randomUUID();
  const admin2Id = crypto.randomUUID();
  const studentId = crypto.randomUUID();
  const admin1SessionId = crypto.randomUUID();
  const studentSessionId = crypto.randomUUID();
  const future = new Date(Date.now() + 3600_000);

  const db = createAdminTestDb({
    seedUsers: [
      { id: admin1Id, email: 'admin1@example.test', name: 'Admin One', role: 'ADMIN', isActive: true, passwordHash: 'secret-hash-1', createdAt: new Date('2026-01-03T00:00:00Z') },
      { id: admin2Id, email: 'admin2@example.test', name: 'Admin Two', role: 'ADMIN', isActive: true, passwordHash: 'secret-hash-2', createdAt: new Date('2026-01-02T00:00:00Z') },
      { id: studentId, email: 'student@example.test', name: 'Student Alpha', role: 'STUDENT', isActive: true, passwordHash: 'secret-hash-3', createdAt: new Date('2026-01-01T00:00:00Z') },
    ],
    seedAuthSessions: [
      { id: admin1SessionId, userId: admin1Id, expiresAt: future, revokedAt: null },
      { id: studentSessionId, userId: studentId, expiresAt: future, revokedAt: null },
    ],
  });

  const app = createApp({
    database: db,
    clientUrl: CLIENT_URL,
    config: { NODE_ENV: 'test', JWT_SECRET: TEST_SECRET },
    sendMail: async () => {},
  });

  await withServer(app, async (baseUrl) => {
    const adminHeaders = makeAuthHeaders(admin1SessionId, admin1Id);

    // Paginated user search excludes passwordHash and private logs.
    const listRes = await fetch(`${baseUrl}/api/v1/admin/users?search=student&page=1&pageSize=10`, {
      headers: adminHeaders,
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.totalItems, 1);
    assert.equal(listBody.items[0].email, 'student@example.test');
    assert.equal(listBody.items[0].passwordHash, undefined);

    // Revoke student sessions.
    const revokeRes = await fetch(`${baseUrl}/api/v1/admin/users/${studentId}/revoke-sessions`, {
      method: 'POST',
      headers: adminHeaders,
    });
    assert.equal(revokeRes.status, 200);
    const revokeBody = await revokeRes.json();
    assert.deepEqual(revokeBody, { id: studentId, revokedSessions: 1 });
    assert.notEqual(db.authSessions.get(studentSessionId).revokedAt, null);

    // Delete student account cleanly.
    const deleteStudentRes = await fetch(`${baseUrl}/api/v1/admin/users/${studentId}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    assert.equal(deleteStudentRes.status, 200);
    assert.deepEqual(await deleteStudentRes.json(), { id: studentId, deleted: true });

    // Concurrent race: deleting admin2 and deactivating admin1 at the same time
    // must preserve at least one active admin (one succeeds, the other gets 409 LAST_ADMIN).
    const [raceDelete, raceDeactivate] = await Promise.all([
      fetch(`${baseUrl}/api/v1/admin/users/${admin2Id}`, {
        method: 'DELETE',
        headers: adminHeaders,
      }),
      fetch(`${baseUrl}/api/v1/admin/users/${admin1Id}/deactivate`, {
        method: 'POST',
        headers: adminHeaders,
      }),
    ]);
    const statuses = [raceDelete.status, raceDeactivate.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const activeAdminsRemaining = [...db.users.values()].filter(
      (user) => user.role === 'ADMIN' && user.isActive,
    );
    assert.equal(activeAdminsRemaining.length, 1);

    // Provisioning a new admin works and writes a secret-free audit record.
    const createRes = await fetch(`${baseUrl}/api/v1/admin/users/admins`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Admin Three',
        email: 'admin3@example.test',
        password: 'StrongPassword123!',
      }),
    });
    assert.equal(createRes.status, 201);
    const createdAdmin = await createRes.json();
    assert.equal(createdAdmin.email, 'admin3@example.test');
    assert.equal(createdAdmin.passwordHash, undefined);

    const actions = db.auditLogs.map((entry) => entry.action);
    assert.ok(actions.includes('USER_SESSIONS_REVOKED'));
    assert.ok(actions.includes('USER_DELETED'));
    assert.ok(actions.includes('ADMIN_CREATED'));
    for (const entry of db.auditLogs) {
      assert.equal(entry.details?.password, undefined);
      assert.equal(entry.details?.passwordHash, undefined);
    }
  });
});

test('BE-21 content validation & activation reuse shared importer validator and enforce version safety', async () => {
  clearContentCache();
  const baseline = await getValidatedContent();

  const adminId = crypto.randomUUID();
  const adminSessionId = crypto.randomUUID();
  const future = new Date(Date.now() + 3600_000);
  const db = createAdminTestDb({
    seedUsers: [
      { id: adminId, email: 'admin@example.test', name: 'Content Admin', role: 'ADMIN', isActive: true, passwordHash: 'hash' },
    ],
    seedAuthSessions: [
      { id: adminSessionId, userId: adminId, expiresAt: future, revokedAt: null },
    ],
  });

  const app = createApp({
    database: db,
    clientUrl: CLIENT_URL,
    config: { NODE_ENV: 'test', JWT_SECRET: TEST_SECRET },
    sendMail: async () => {},
  });

  try {
    await withServer(app, async (baseUrl) => {
      const adminHeaders = makeAuthHeaders(adminSessionId, adminId);

      // 1. Read active validated content.
      const getRes = await fetch(`${baseUrl}/api/v1/admin/content`, { headers: adminHeaders });
      assert.equal(getRes.status, 200);
      const activeContent = await getRes.json();
      assert.equal(activeContent.version, baseline.version);

      // 2. Invalid bundle (blocked word in word list + duplicate key membership + missing prerequisite).
      const invalidBundle = {
        ...structuredClone(baseline.bundle),
        version: 'content-v2-invalid',
        keyGroups: [
          {
            id: 1,
            name: 'Home Row',
            keys: ['a', 's', 'd', 'f', 'j', 'k', 'l'],
            prerequisiteId: 999,
            source: 'admin-test',
          },
          {
            id: 2,
            name: 'Duplicate Key Group',
            keys: ['a', 'e'],
            prerequisiteId: 1,
            source: 'admin-test',
          },
        ],
        wordLists: [
          {
            ...structuredClone(baseline.bundle.wordLists[0]),
            version: 'content-v2-invalid',
            words: ['sad', 'badword'],
          },
        ],
        blockedWords: ['badword'],
      };

      const validateRes = await fetch(`${baseUrl}/api/v1/admin/content/validate`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ bundle: invalidBundle }),
      });
      assert.equal(validateRes.status, 200);
      const validationBody = await validateRes.json();
      assert.equal(validationBody.ok, false);
      const codes = new Set(validationBody.errors.map((issue) => issue.code));
      assert.ok(codes.has('DUPLICATE_KEY_MEMBERSHIP'));
      assert.ok(codes.has('UNKNOWN_PREREQUISITE'));
      assert.ok(codes.has('BLOCKED_WORD_IN_LIST'));

      // Attempting to activate invalid content fails with 400 INVALID_CONTENT.
      const badActivateRes = await fetch(`${baseUrl}/api/v1/admin/content/activate`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          expectedCurrentVersion: baseline.version,
          bundle: invalidBundle,
        }),
      });
      assert.equal(badActivateRes.status, 400);
      assert.equal((await badActivateRes.json()).error.code, 'INVALID_CONTENT');

      // 3. Stale expectedCurrentVersion fails with 409 CONFLICT.
      const validNextBundle = {
        ...structuredClone(baseline.bundle),
        version: `${baseline.version}-next`,
      };
      const staleRes = await fetch(`${baseUrl}/api/v1/admin/content/activate`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          expectedCurrentVersion: 'wrong-version',
          bundle: validNextBundle,
        }),
      });
      assert.equal(staleRes.status, 409);
      assert.equal((await staleRes.json()).error.code, 'CONFLICT');

      // 4. Valid content activates and records a CONTENT_ACTIVATED audit entry.
      const activateRes = await fetch(`${baseUrl}/api/v1/admin/content/activate`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          expectedCurrentVersion: baseline.version,
          bundle: validNextBundle,
        }),
      });
      assert.equal(activateRes.status, 200);
      const activated = await activateRes.json();
      assert.equal(activated.activated, true);
      assert.equal(activated.version, `${baseline.version}-next`);
      assert.ok(db.auditLogs.some((entry) => entry.action === 'CONTENT_ACTIVATED'));
    });
  } finally {
    // Always restore default content cache so subsequent tests see the disk bundle.
    clearContentCache();
  }
});

test('BE-21 settings activation enforces expected-version checks and leaves active assignments unchanged', async () => {
  const adminId = crypto.randomUUID();
  const studentId = crypto.randomUUID();
  const adminSessionId = crypto.randomUUID();
  const future = new Date(Date.now() + 3600_000);
  let clock = new Date('2026-06-01T12:00:00.000Z');

  const db = createAdminTestDb({
    seedUsers: [
      { id: adminId, email: 'admin@example.test', name: 'Settings Admin', role: 'ADMIN', isActive: true, passwordHash: 'hash' },
      { id: studentId, email: 'learner@example.test', name: 'Learner', role: 'STUDENT', isActive: true, passwordHash: 'hash' },
    ],
    seedAuthSessions: [
      { id: adminSessionId, userId: adminId, expiresAt: future, revokedAt: null },
    ],
  });

  const now = () => clock;
  const app = createApp({
    database: db,
    clientUrl: CLIENT_URL,
    config: { NODE_ENV: 'test', JWT_SECRET: TEST_SECRET },
    sendMail: async () => {},
    now,
  });

  const sessionService = createSessionService({
    database: db,
    now,
    random: () => 0.25,
  });

  // Start an active session before settings change.
  const student = db.users.get(studentId);
  const activeAssignment = await sessionService.start(student, { mode: 'practice' });
  const beforeRow = db.typingSessions.get(activeAssignment.sessionId);
  assert.equal(beforeRow.settingsId, 'teammate-migration-v1');
  assert.equal(beforeRow.rules.accuracyGate, 95);

  await withServer(app, async (baseUrl) => {
    const adminHeaders = makeAuthHeaders(adminSessionId, adminId);

    // GET /admin/settings returns active immutable policy.
    const getRes = await fetch(`${baseUrl}/api/v1/admin/settings`, { headers: adminHeaders });
    assert.equal(getRes.status, 200);
    const currentSettings = await getRes.json();
    assert.equal(currentSettings.currentVersion, 'teammate-migration-v1');
    assert.equal(currentSettings.rawAccuracyGatePercent, 95);

    // Stale expectedCurrentVersion fails with 409 CONFLICT.
    const staleRes = await fetch(`${baseUrl}/api/v1/admin/settings/activate`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        expectedCurrentVersion: 'v9.9.9',
        rawAccuracyGatePercent: 96,
      }),
    });
    assert.equal(staleRes.status, 409);

    // Invalid threshold order fails with 400 INVALID_REQUEST.
    const invalidOrderRes = await fetch(`${baseUrl}/api/v1/admin/settings/activate`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        expectedCurrentVersion: 'teammate-migration-v1',
        rawAccuracyGatePercent: 90,
        difficultyReductionPercent: 92,
      }),
    });
    assert.equal(invalidOrderRes.status, 400);

    // Valid activation creates immutable v1.0.1 and records audit log.
    clock = new Date('2026-06-01T12:05:00.000Z');
    const activateRes = await fetch(`${baseUrl}/api/v1/admin/settings/activate`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        expectedCurrentVersion: 'teammate-migration-v1',
        rawAccuracyGatePercent: 97,
        difficultyReductionPercent: 91,
        initialLatencyCutoffMs: 1800,
      }),
    });
    assert.equal(activateRes.status, 200);
    const activated = await activateRes.json();
    assert.equal(activated.activated, true);
    assert.equal(activated.currentVersion, 'v1.0.1');
    assert.equal(activated.rawAccuracyGatePercent, 97);
    assert.ok(db.auditLogs.some((entry) => entry.action === 'SETTINGS_ACTIVATED'));
  });

  // Existing active assignment still has its original captured policy untouched.
  const unchangedRow = db.typingSessions.get(activeAssignment.sessionId);
  assert.equal(unchangedRow.settingsId, 'teammate-migration-v1');
  assert.equal(unchangedRow.rules.accuracyGate, 95);

  // A new session started after activation captures v1.0.1.
  const newAssignment = await sessionService.start(student, { mode: 'practice' });
  const newRow = db.typingSessions.get(newAssignment.sessionId);
  assert.equal(newRow.settingsId, 'v1.0.1');
  assert.equal(newRow.rules.accuracyGate, 97);
});

test('sanitizeAuditDetails strips secrets and private learner keystroke logs', () => {
  const sanitized = sanitizeAuditDetails({
    role: 'ADMIN',
    password: 'secret',
    passwordHash: 'hash',
    token: 'tok',
    events: [{ key: 'a', t: 10 }],
    keystrokes: ['a'],
  });
  assert.deepEqual(sanitized, { role: 'ADMIN' });
});
