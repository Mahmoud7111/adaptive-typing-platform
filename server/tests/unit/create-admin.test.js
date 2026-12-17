/**
 * Unit tests for production Admin provisioning CLI (`create-admin.js`).
 * Verifies shared email/password validation, 12-char minimum, secret-free errors,
 * DIRECT_DATABASE_URL preference, and non-destructive existing-email handling.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import {
  createProductionAdmin,
  readDatabaseUrl,
  validateAdminCredentials,
} from '../../src/scripts/create-admin.js';

function createMemoryAdminDb(existingEmails = []) {
  const users = new Map(
    existingEmails.map((email, idx) => [
      email,
      {
        id: `existing-${idx}`,
        email,
        role: 'STUDENT',
        isActive: true,
        emailVerifiedAt: null,
        passwordHash: 'unchanged-hash',
      },
    ]),
  );
  const audits = [];

  const tx = {
    $queryRaw: async () => [],
    user: {
      async create({ data }) {
        if (users.has(data.email)) {
          const err = new Error('Unique constraint failed');
          err.code = 'P2002';
          throw err;
        }
        const record = {
          id: `admin-${users.size + 1}`,
          username: null,
          timezone: 'UTC',
          experienceLevel: 'beginner',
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
          authProvider: 'local',
          ...data,
        };
        users.set(record.email, record);
        return record;
      },
    },
    adminAuditLog: {
      async create({ data }) {
        audits.push(data);
        return data;
      },
    },
  };

  return {
    users,
    audits,
    $transaction: async (callback) => callback(tx),
  };
}

test('readDatabaseUrl prefers DIRECT_DATABASE_URL over DATABASE_URL and validates protocol', () => {
  assert.equal(
    readDatabaseUrl({
      DIRECT_DATABASE_URL: 'postgresql://direct.neon.tech/db',
      DATABASE_URL: 'postgresql://pooler.neon.tech/db',
    }),
    'postgresql://direct.neon.tech/db',
  );
  assert.equal(
    readDatabaseUrl({
      DATABASE_URL: 'postgres://localhost:5432/typeflow_dev',
    }),
    'postgres://localhost:5432/typeflow_dev',
  );
  assert.throws(
    () => readDatabaseUrl({ DATABASE_URL: 'mysql://localhost:3306/db' }),
    /postgres: or postgresql:/,
  );
});

test('validateAdminCredentials enforces shared rules plus 12-char minimum without leaking passwords', () => {
  assert.throws(
    () => validateAdminCredentials({ ADMIN_EMAIL: 'not-an-email', ADMIN_PASSWORD: 'StrongPassword123' }),
    /ADMIN_EMAIL/,
  );

  // Valid for 8-char user registration, but rejected by 12-char Admin requirement
  assert.throws(
    () => validateAdminCredentials({ ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'ShortPass1' }),
    (err) => err.message.includes('12-72 bytes') && !err.message.includes('ShortPass1'),
  );

  // Missing digit
  assert.throws(
    () => validateAdminCredentials({ ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'OnlyLettersHere' }),
    (err) => !err.message.includes('OnlyLettersHere'),
  );

  const normalized = validateAdminCredentials({
    ADMIN_EMAIL: '  Admin@Example.COM ',
    ADMIN_PASSWORD: 'StrongAdminPassword99',
  });
  assert.equal(normalized.email, 'admin@example.com');
  assert.equal(normalized.password, 'StrongAdminPassword99');
});

test('createProductionAdmin creates verified active ADMIN with audit log and stops on duplicate email', async () => {
  const db = createMemoryAdminDb(['existing@example.com']);
  const password = 'StrongAdminPassword99';

  const created = await createProductionAdmin({
    database: db,
    env: {
      ADMIN_EMAIL: 'Owner@Example.com',
      ADMIN_PASSWORD: password,
    },
  });

  assert.equal(created.email, 'owner@example.com');
  assert.equal(created.role, 'admin');

  const stored = db.users.get('owner@example.com');
  assert.equal(stored.role, 'ADMIN');
  assert.equal(stored.isActive, true);
  assert.ok(stored.emailVerifiedAt instanceof Date);
  assert.equal(await bcrypt.compare(password, stored.passwordHash), true);

  assert.equal(db.audits.length, 1);
  assert.equal(db.audits[0].action, 'ADMIN_CREATED');
  assert.equal(db.audits[0].adminId, null);

  // Existing account must reject with EMAIL_REGISTERED without modifying role or passwordHash.
  await assert.rejects(
    () =>
      createProductionAdmin({
        database: db,
        env: {
          ADMIN_EMAIL: 'existing@example.com',
          ADMIN_PASSWORD: password,
        },
      }),
    (err) => err.code === 'EMAIL_REGISTERED' && err.status === 409,
  );
  const untouched = db.users.get('existing@example.com');
  assert.equal(untouched.role, 'STUDENT');
  assert.equal(untouched.passwordHash, 'unchanged-hash');
});
