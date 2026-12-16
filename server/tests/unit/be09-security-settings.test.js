/**
 * Unit tests for BE-09: profile/security/settings service behavior.
 * Covers SYS-1–9, 41, 43, 45, 48–49, 56:
 * - One-use token reuse/expiry and inactive-account reset rejection
 * - Generic forgot-password/resend-verification responses without secret leakage
 * - Session revocation, CSRF, owner/role denial, cookie options, and env redaction
 * - Partial preference merges preserving omitted fields
 * - Admin provisioning and serialized last-admin concurrency protection
 * - Immutable versioned settings activation without altering active assignments
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

import { createAuthService } from '../../src/modules/auth/service.js';
import { cookieOptions, csrfToken } from '../../src/modules/auth/tokens.js';
import { createUserService } from '../../src/modules/users/service.js';
import {
  createSettingsService,
  deriveNextVersionId,
  getActiveSettings,
  STARTER_SETTINGS_ID,
} from '../../src/modules/settings/service.js';
import { createSessionService } from '../../src/modules/sessions/service.js';
import {
  createAuthMiddleware,
  csrf,
  requireOwner,
  requireRole,
} from '../../src/middleware/auth.js';
import {
  parseEnvironment,
  redactEnvironment,
} from '../../src/config/env.js';

const TEST_JWT_SECRET = 'test-only-be09-secret-with-more-than-32-chars';
const TEST_CONFIG = {
  NODE_ENV: 'test',
  CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: TEST_JWT_SECRET,
  COOKIE_SAME_SITE: 'lax',
  COOKIE_SECURE: 'auto',
};

const BASE_POLICY = {
  accuracyGate: 95,
  difficultyReductionThreshold: 90,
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

/** Minimal in-memory database double supporting Prisma transaction & advisory lock semantics. */
function createMemoryDb() {
  const users = new Map();
  const emailTokens = new Map();
  const authSessions = new Map();
  const settingVersions = new Map();
  const auditLogs = [];
  const typingSessions = new Map();
  const keyGroups = [
    { id: 1, name: 'Home row', keys: 'asdfjkl', prerequisiteId: null, isActive: true },
  ];
  const keyStats = new Map();

  let lockChain = Promise.resolve();
  const acquireLock = async () => {
    const prev = lockChain;
    let release;
    lockChain = new Promise((resolve) => {
      release = resolve;
    });
    await prev;
    return release;
  };

  const db = {
    _users: users,
    _emailTokens: emailTokens,
    _authSessions: authSessions,
    _settingVersions: settingVersions,
    _auditLogs: auditLogs,
    _typingSessions: typingSessions,

    async $transaction(work) {
      const release = await acquireLock();
      try {
        return await work(db);
      } finally {
        release();
      }
    },
    async $queryRaw() {
      return [];
    },
    async $executeRaw() {
      return 0;
    },

    user: {
      async create({ data }) {
        for (const existing of users.values()) {
          if (existing.email === data.email) {
            const err = new Error('Unique constraint');
            err.code = 'P2002';
            throw err;
          }
        }
        const record = {
          id: data.id ?? randomUUID(),
          email: data.email,
          pendingEmail: null,
          passwordHash: data.passwordHash,
          role: data.role ?? 'STUDENT',
          isActive: data.isActive ?? true,
          emailVerifiedAt: data.emailVerifiedAt ?? null,
          name: data.name ?? null,
          timezone: data.timezone ?? 'UTC',
          targetWpm: data.targetWpm ?? 40,
          dailyGoalMinutes: data.dailyGoalMinutes ?? 10,
          largeText: data.largeText ?? false,
          reducedPressure: data.reducedPressure ?? false,
          themePreference: data.themePreference ?? 'system',
          uiLocale: data.uiLocale ?? 'en',
          placementDone: data.placementDone ?? false,
          xp: 0,
          level: 1,
          streak: 0,
        };
        users.set(record.id, record);
        return { ...record };
      },
      async findUnique({ where }) {
        if (where.id) {
          const found = users.get(where.id);
          return found ? { ...found } : null;
        }
        if (where.email) {
          for (const u of users.values()) {
            if (u.email === where.email) return { ...u };
          }
        }
        return null;
      },
      async findFirst({ where }) {
        for (const u of users.values()) {
          if (where.id?.not && u.id === where.id.not) continue;
          if (where.OR) {
            const matched = where.OR.some(
              (cond) =>
                (cond.email && u.email === cond.email) ||
                (cond.pendingEmail && u.pendingEmail === cond.pendingEmail),
            );
            if (matched) return { ...u };
          }
        }
        return null;
      },
      async count({ where }) {
        let count = 0;
        for (const u of users.values()) {
          if (where.role && u.role !== where.role) continue;
          if (where.isActive !== undefined && u.isActive !== where.isActive) continue;
          if (where.id?.not && u.id === where.id.not) continue;
          count += 1;
        }
        return count;
      },
      async update({ where, data }) {
        const current = users.get(where.id);
        if (!current) throw new Error('User not found');
        if (data.email && data.email !== current.email) {
          for (const other of users.values()) {
            if (other.id !== current.id && other.email === data.email) {
              const err = new Error('Unique constraint');
              err.code = 'P2002';
              throw err;
            }
          }
        }
        const next = { ...current, ...data };
        users.set(where.id, next);
        return { ...next };
      },
      async updateMany({ where, data }) {
        let count = 0;
        for (const [id, u] of users.entries()) {
          if (where.id && id !== where.id) continue;
          if (where.passwordHash && u.passwordHash !== where.passwordHash) continue;
          users.set(id, { ...u, ...data });
          count += 1;
        }
        return { count };
      },
      async delete({ where }) {
        users.delete(where.id);
      },
    },

    emailToken: {
      async create({ data }) {
        emailTokens.set(data.hash, { ...data });
        return { ...data };
      },
      async findUnique({ where }) {
        const found = emailTokens.get(where.hash);
        return found ? { ...found } : null;
      },
      async deleteMany({ where }) {
        let count = 0;
        for (const [hash, rec] of [...emailTokens.entries()]) {
          if (where.hash && hash !== where.hash) continue;
          if (where.userId && rec.userId !== where.userId) continue;
          if (where.purpose && rec.purpose !== where.purpose) continue;
          if (where.expiresAt?.gt && !(rec.expiresAt > where.expiresAt.gt)) continue;
          emailTokens.delete(hash);
          count += 1;
        }
        return { count };
      },
    },

    authSession: {
      async create({ data }) {
        const record = {
          id: data.id ?? randomUUID(),
          userId: data.userId,
          expiresAt: data.expiresAt,
          revokedAt: null,
        };
        authSessions.set(record.id, record);
        return { ...record };
      },
      async findUnique({ where, include }) {
        const found = authSessions.get(where.id);
        if (!found) return null;
        return {
          ...found,
          ...(include?.user ? { user: users.get(found.userId) ?? null } : {}),
        };
      },
      async updateMany({ where, data }) {
        let count = 0;
        for (const [id, s] of authSessions.entries()) {
          if (where.id && id !== where.id) continue;
          if (where.userId && s.userId !== where.userId) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          authSessions.set(id, { ...s, ...data });
          count += 1;
        }
        return { count };
      },
    },

    settingVersion: {
      async findFirst({ orderBy } = {}) {
        const list = [...settingVersions.values()];
        if (list.length === 0) return null;
        if (orderBy) {
          list.sort(
            (a, b) =>
              b.createdAt.getTime() - a.createdAt.getTime() ||
              b.id.localeCompare(a.id),
          );
        }
        return { ...list[0], values: { ...list[0].values } };
      },
      async findUnique({ where }) {
        const found = settingVersions.get(where.id);
        return found ? { ...found, values: { ...found.values } } : null;
      },
      async create({ data }) {
        const record = {
          id: data.id,
          values: { ...data.values },
          createdAt: data.createdAt ?? new Date(),
        };
        settingVersions.set(record.id, record);
        return { ...record, values: { ...record.values } };
      },
    },

    adminAuditLog: {
      async create({ data }) {
        auditLogs.push({ id: randomUUID(), ...data });
      },
    },

    forumThread: {
      async findMany() {
        return [];
      },
    },
    forumPost: {
      async deleteMany() {
        return { count: 0 };
      },
    },

    keyGroup: {
      async findMany() {
        return keyGroups;
      },
    },
    keyStat: {
      async createMany({ data }) {
        for (const row of data) {
          const composite = `${row.userId}:${row.key}`;
          if (!keyStats.has(composite)) {
            keyStats.set(composite, {
              ...row,
              accuracy: null,
              avgMs: null,
              attempts: 0,
              latencySamples: 0,
              sessions: 0,
              nextReviewAt: null,
            });
          }
        }
      },
      async findMany({ where }) {
        return [...keyStats.values()].filter((row) => {
          if (where.userId && row.userId !== where.userId) return false;
          if (where.status?.in && !where.status.in.includes(row.status)) return false;
          if (typeof where.status === 'string' && row.status !== where.status) return false;
          if (where.nextReviewAt?.lte) {
            if (!row.nextReviewAt || row.nextReviewAt > where.nextReviewAt.lte) return false;
          }
          return true;
        });
      },
    },

    typingSession: {
      async findFirst() {
        return null;
      },
      async create({ data }) {
        const record = {
          id: randomUUID(),
          source: 'fallback',
          status: 'created',
          ...data,
        };
        typingSessions.set(record.id, record);
        return { ...record };
      },
      async findUnique({ where }) {
        return typingSessions.get(where.id) ?? null;
      },
    },
  };

  return db;
}

function extractToken(mailText) {
  const match = String(mailText).match(/token=([a-f0-9]+)/);
  return match?.[1] ?? null;
}

// ---------------------------------------------------------------------------
// 1. One-Use Tokens, Expiry, Generic Reset/Resend Responses (SYS-1–6, SYS-41)
// ---------------------------------------------------------------------------

test('one-use tokens reject reuse, expiry, wrong email, and inactive account reset; forgot/resend stay generic', async () => {
  const db = createMemoryDb();
  let clock = new Date('2026-12-10T10:00:00.000Z');
  const sent = [];

  const auth = createAuthService({
    database: db,
    config: TEST_CONFIG,
    sendMail: async (msg) => sent.push(msg),
    now: () => clock,
  });

  await auth.register({ email: 'alice@example.test', password: 'StrongPassword1' });
  const verifyToken = extractToken(sent.at(-1).text);
  assert.ok(verifyToken);

  // Wrong email cannot consume the token
  await assert.rejects(
    auth.verify({ email: 'other@example.test', token: verifyToken }),
    (err) => err.code === 'INVALID_TOKEN',
  );

  // Valid verify succeeds once, second attempt (reuse) is rejected
  await auth.verify({ email: 'alice@example.test', token: verifyToken });
  await assert.rejects(
    auth.verify({ email: 'alice@example.test', token: verifyToken }),
    (err) => err.code === 'INVALID_TOKEN',
  );

  // Generic resend response for unknown and already-verified emails (no mail sent)
  const mailsBeforeResend = sent.length;
  const r1 = await auth.resend({ email: 'unknown@example.test' });
  const r2 = await auth.resend({ email: 'alice@example.test' });
  assert.deepEqual(r1, r2);
  assert.equal(sent.length, mailsBeforeResend);

  // Generic forgot-password response for unknown vs existing email
  const f1 = await auth.forgot({ email: 'unknown@example.test' });
  const f2 = await auth.forgot({ email: 'alice@example.test' });
  assert.deepEqual(f1, f2);
  const resetToken = extractToken(sent.at(-1).text);
  assert.ok(resetToken);

  // Expired reset token (> 1 hour) is rejected
  clock = new Date(clock.getTime() + 61 * 60 * 1000);
  await assert.rejects(
    auth.reset({ token: resetToken, password: 'NewStrongPassword2' }),
    (err) => err.code === 'INVALID_TOKEN',
  );

  // Fresh reset token for an inactive account is also rejected
  clock = new Date('2026-12-10T12:00:00.000Z');
  await auth.forgot({ email: 'alice@example.test' });
  const activeResetToken = extractToken(sent.at(-1).text);
  const alice = await db.user.findUnique({ where: { email: 'alice@example.test' } });
  await db.user.update({ where: { id: alice.id }, data: { isActive: false } });
  await assert.rejects(
    auth.reset({ token: activeResetToken, password: 'NewStrongPassword2' }),
    (err) => err.code === 'INVALID_TOKEN',
  );
});

// ---------------------------------------------------------------------------
// 2. Revocation, CSRF, Owner/Role Denial, Cookie & Env Policy (SYS-41, 48-49)
// ---------------------------------------------------------------------------

test('auth middleware rejects revoked sessions, CSRF rejects tampered tokens, and role/owner checks deny unauthorized callers', async () => {
  const db = createMemoryDb();
  const now = new Date('2026-12-10T10:00:00.000Z');
  const user = await db.user.create({
    data: {
      email: 'student@example.test',
      passwordHash: await bcrypt.hash('StrongPass1', 4),
      role: 'STUDENT',
      isActive: true,
      emailVerifiedAt: now,
    },
  });
  const session = await db.authSession.create({
    data: { userId: user.id, expiresAt: new Date(now.getTime() + 3600_000) },
  });
  const token = jwt.sign({ sub: user.id }, TEST_JWT_SECRET, {
    jwtid: session.id,
    expiresIn: '1h',
    algorithm: 'HS256',
    issuer: 'typeflow',
    audience: 'typeflow-client',
  });

  const middleware = createAuthMiddleware({
    database: db,
    config: TEST_CONFIG,
    now: () => now,
  });

  const runMiddleware = (mw, req) =>
    new Promise((resolve) => {
      let cleared = false;
      const res = {
        clearCookie() {
          cleared = true;
        },
      };
      mw(req, res, (err) => resolve({ err, cleared }));
    });

  // Active session authenticates cleanly
  const reqOk = { cookies: { token } };
  const okRes = await runMiddleware(middleware, reqOk);
  assert.equal(okRes.err, undefined);
  assert.equal(reqOk.user.id, user.id);

  // Revoked session is rejected and clears cookie
  await db.authSession.updateMany({ where: { id: session.id }, data: { revokedAt: now } });
  const revokedRes = await runMiddleware(middleware, { cookies: { token } });
  assert.equal(revokedRes.err?.code, 'UNAUTHENTICATED');
  assert.equal(revokedRes.cleared, true);

  // CSRF middleware enforces timing-safe session-bound token
  const validCsrf = csrfToken(session.id, TEST_JWT_SECRET);
  const csrfMw = csrf(TEST_CONFIG);
  const csrfOk = await runMiddleware(csrfMw, {
    authSessionId: session.id,
    get: () => validCsrf,
  });
  assert.equal(csrfOk.err, undefined);

  const csrfBad = await runMiddleware(csrfMw, {
    authSessionId: session.id,
    get: () => '0'.repeat(64),
  });
  assert.equal(csrfBad.err?.code, 'CSRF_FAILED');

  // Role and owner denial
  const roleDenied = await runMiddleware(requireRole('ADMIN'), { user });
  assert.equal(roleDenied.err?.code, 'FORBIDDEN');

  const ownerDenied = await runMiddleware(
    requireOwner((r) => r.params.ownerId),
    { user, params: { ownerId: randomUUID() } },
  );
  assert.equal(ownerDenied.err?.code, 'FORBIDDEN');

  const ownerAllowed = await runMiddleware(
    requireOwner((r) => r.params.ownerId),
    { user, params: { ownerId: user.id } },
  );
  assert.equal(ownerAllowed.err, undefined);

  // Cookie options & env redaction never expose secrets
  assert.deepEqual(cookieOptions({ NODE_ENV: 'production' }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
    path: '/',
  });
  assert.equal(
    cookieOptions({ NODE_ENV: 'development', COOKIE_SAME_SITE: 'none' }).secure,
    true,
  );
  const parsed = parseEnvironment({
    DATABASE_URL: 'postgresql://localhost/typeflow_dev',
    CLIENT_URL: 'http://localhost:5173',
    JWT_SECRET: TEST_JWT_SECRET,
    SMTP_PASSWORD: 'super-secret-smtp-password',
    LLM_API_KEY: 'sk-super-secret-key',
  });
  const redacted = redactEnvironment(parsed);
  assert.equal('JWT_SECRET' in redacted, false);
  assert.equal('DATABASE_URL' in redacted, false);
  assert.equal('SMTP_PASSWORD' in redacted, false);
  assert.equal('LLM_API_KEY' in redacted, false);
});

// ---------------------------------------------------------------------------
// 3. Partial Preference Merges & Last-Admin Concurrency (SYS-7–9, 43, 56)
// ---------------------------------------------------------------------------

test('partial preferences preserve omitted fields; admin provisioning and last-admin protection serialize concurrently', async () => {
  const db = createMemoryDb();
  const now = new Date('2026-12-10T10:00:00.000Z');
  const users = createUserService({
    database: db,
    config: TEST_CONFIG,
    sendMail: async () => {},
    now: () => now,
  });

  const student = await db.user.create({
    data: {
      email: 'prefs@example.test',
      passwordHash: await bcrypt.hash('StrongPass1', 4),
      role: 'STUDENT',
      isActive: true,
      emailVerifiedAt: now,
      name: 'Layla',
      themePreference: 'dark',
      uiLocale: 'en',
    },
  });

  // Partial update of uiLocale must preserve themePreference and name
  const merged = await users.update(student.id, {
    preferences: { uiLocale: 'ar', themePreference: undefined },
  });
  assert.equal(merged.name, 'Layla');
  assert.deepEqual(merged.preferences, { themePreference: 'dark', uiLocale: 'ar' });

  // Non-admin cannot provision another admin
  await assert.rejects(
    users.createAdmin(student, { email: 'newadmin@example.test', password: 'StrongPassword1' }),
    (err) => err.code === 'FORBIDDEN',
  );

  // Admin creates second admin -> returns public DTO (no passwordHash) and logs audit entry
  const admin1 = await db.user.create({
    data: {
      email: 'admin1@example.test',
      passwordHash: await bcrypt.hash('AdminPass123', 4),
      role: 'ADMIN',
      isActive: true,
      emailVerifiedAt: now,
    },
  });

  const admin2 = await users.createAdmin(admin1, {
    email: 'admin2@example.test',
    password: 'AdminPass456',
    name: 'Second Admin',
  });
  assert.equal(admin2.role, 'admin');
  assert.equal('passwordHash' in admin2, false);
  assert.equal(db._auditLogs.some((log) => log.action === 'ADMIN_CREATED'), true);

  // Concurrent deactivations of the two remaining active admins:
  // exactly ONE succeeds and the other is rejected with LAST_ADMIN!
  const [res1, res2] = await Promise.allSettled([
    users.deactivateUser(admin1, admin2.id),
    users.deactivateUser(admin1, admin1.id),
  ]);
  const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
  const rejected = [res1, res2].filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, 'LAST_ADMIN');

  // At least one active admin remains
  const remainingActiveAdmins = await db.user.count({
    where: { role: 'ADMIN', isActive: true },
  });
  assert.equal(remainingActiveAdmins, 1);
});

// ---------------------------------------------------------------------------
// 4. Immutable Settings Activation & Active-Assignment Isolation (SYS-45, 48)
// ---------------------------------------------------------------------------

test('immutable settings activation enforces expected version, bounds, and never alters active assignments', async () => {
  const db = createMemoryDb();
  let clock = new Date('2026-12-10T10:00:00.000Z');

  await db.settingVersion.create({
    data: {
      id: STARTER_SETTINGS_ID,
      values: BASE_POLICY,
      createdAt: clock,
    },
  });

  const admin = await db.user.create({
    data: {
      email: 'settings-admin@example.test',
      passwordHash: await bcrypt.hash('AdminPass123', 4),
      role: 'ADMIN',
      isActive: true,
      emailVerifiedAt: clock,
    },
  });
  const student = await db.user.create({
    data: {
      email: 'settings-student@example.test',
      passwordHash: await bcrypt.hash('StudentPass123', 4),
      role: 'STUDENT',
      isActive: true,
      emailVerifiedAt: clock,
      targetWpm: 40,
      timezone: 'UTC',
    },
  });

  const settingsService = createSettingsService({
    database: db,
    now: () => clock,
  });
  const sessionService = createSessionService({
    database: db,
    now: () => clock,
    random: () => 0.25,
  });

  // 1. Start an active session BEFORE settings activation
  const activeBefore = await sessionService.start(student, { mode: 'practice' });
  assert.equal(activeBefore.rules.settingsVersion, STARTER_SETTINGS_ID);
  const storedBefore = await db.typingSession.findUnique({
    where: { id: activeBefore.sessionId },
  });
  assert.equal(storedBefore.settingsId, STARTER_SETTINGS_ID);
  assert.equal(storedBefore.rules.accuracyGate, 95);

  // 2. Non-admin cannot activate settings
  await assert.rejects(
    settingsService.activate(student, {
      expectedCurrentVersion: STARTER_SETTINGS_ID,
      rawAccuracyGatePercent: 96,
    }),
    (err) => err.code === 'FORBIDDEN',
  );

  // 3. Stale expectedCurrentVersion is rejected with 409 CONFLICT
  await assert.rejects(
    settingsService.activate(admin, {
      expectedCurrentVersion: 'v9.9.9',
      rawAccuracyGatePercent: 96,
    }),
    (err) => err.code === 'CONFLICT',
  );

  // 4. Invalid threshold order (difficultyReductionPercent >= rawAccuracyGatePercent) is rejected
  await assert.rejects(
    settingsService.activate(admin, {
      expectedCurrentVersion: STARTER_SETTINGS_ID,
      rawAccuracyGatePercent: 90,
      difficultyReductionPercent: 92,
    }),
    (err) => err.code === 'INVALID_REQUEST',
  );

  // 5. Valid activation creates a new immutable SettingVersion and writes an audit log
  clock = new Date('2026-12-10T10:05:00.000Z');
  const activation = await settingsService.activate(admin, {
    expectedCurrentVersion: STARTER_SETTINGS_ID,
    rawAccuracyGatePercent: 97,
    difficultyReductionPercent: 91,
    initialLatencyCutoffMs: 1800,
  });
  assert.equal(activation.activated, true);
  assert.equal(activation.previousVersionId, STARTER_SETTINGS_ID);
  assert.equal(activation.version.id, deriveNextVersionId(STARTER_SETTINGS_ID));
  assert.equal(activation.version.values.accuracyGate, 97);
  assert.equal(activation.version.values.difficultyReductionThreshold, 91);
  assert.equal(activation.version.values.latencyCutoffMs, 1800);
  assert.equal(db._auditLogs.some((log) => log.action === 'SETTINGS_ACTIVATED'), true);

  // 6. Active settings pointer now resolves to the new immutable version,
  //    while the old starter version remains immutable
  const currentActive = await getActiveSettings(db);
  assert.equal(currentActive.id, 'v1.0.1');
  const originalStarter = await settingsService.getById(STARTER_SETTINGS_ID);
  assert.equal(originalStarter.values.accuracyGate, 95);

  // 7. New session started AFTER activation captures the new settings version
  clock = new Date('2026-12-10T10:06:00.000Z');
  const sessionAfter = await sessionService.start(student, { mode: 'practice' });
  assert.equal(sessionAfter.rules.settingsVersion, 'v1.0.1');
  const storedAfter = await db.typingSession.findUnique({
    where: { id: sessionAfter.sessionId },
  });
  assert.equal(storedAfter.settingsId, 'v1.0.1');
  assert.equal(storedAfter.rules.accuracyGate, 97);

  // 8. Existing active assignment started BEFORE activation is completely unchanged!
  const storedBeforeRevisited = await db.typingSession.findUnique({
    where: { id: activeBefore.sessionId },
  });
  assert.equal(storedBeforeRevisited.settingsId, STARTER_SETTINGS_ID);
  assert.equal(storedBeforeRevisited.rules.accuracyGate, 95);
  assert.equal(storedBeforeRevisited.text, activeBefore.text);
});
