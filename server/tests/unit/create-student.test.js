/**
 * Unit tests for verified Student provisioning CLI (`create-student.js`).
 * Verifies shared email/password validation, secret-free errors, optional sample
 * progress/enrollment seeding, and non-destructive duplicate handling.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import {
  createVerifiedStudent,
  validateStudentCredentials,
} from '../../src/scripts/create-student.js';

function createMemoryStudentDb(existingEmails = []) {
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
  const enrollments = [];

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
          id: `student-${users.size + 1}`,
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
    keyGroup: {
      async findMany() {
        return [{ id: 1, name: 'Home Row', keys: 'asdfjkl;', prerequisiteId: null, isActive: true }];
      },
    },
    keyStat: {
      async count() {
        return 0;
      },
      async createMany() {
        return { count: 8 };
      },
    },
    courseVersion: {
      async findFirst() {
        return { id: 'cv-1', courseId: 'c-1', status: 'published' };
      },
    },
    courseEnrollment: {
      async createMany({ data }) {
        enrollments.push(...data);
        return { count: data.length };
      },
    },
  };

  return {
    users,
    enrollments,
    $transaction: async (callback) => callback(tx),
  };
}

test('validateStudentCredentials enforces shared rules without leaking passwords', () => {
  assert.throws(
    () => validateStudentCredentials({ STUDENT_EMAIL: 'bad-email', STUDENT_PASSWORD: 'StrongPass1' }),
    /STUDENT_EMAIL/,
  );

  assert.throws(
    () => validateStudentCredentials({ STUDENT_EMAIL: 'demo@example.com', STUDENT_PASSWORD: 'short' }),
    (err) => !err.message.includes('short'),
  );

  const valid = validateStudentCredentials({
    STUDENT_EMAIL: '  Demo@Example.COM ',
    STUDENT_PASSWORD: 'StudentPass1',
    STUDENT_NAME: 'Portfolio Tester',
  });
  assert.equal(valid.email, 'demo@example.com');
  assert.equal(valid.password, 'StudentPass1');
  assert.equal(valid.name, 'Portfolio Tester');
});

test('createVerifiedStudent creates verified active STUDENT, optional sample data, and stops on duplicate email', async () => {
  const db = createMemoryStudentDb(['taken@example.com']);
  const password = 'StudentPass1';

  const created = await createVerifiedStudent({
    database: db,
    env: {
      STUDENT_EMAIL: 'Tester@Example.com',
      STUDENT_PASSWORD: password,
      SEED_SAMPLE_DATA: 'true',
    },
  });

  assert.equal(created.email, 'tester@example.com');
  assert.equal(created.role, 'student');

  const stored = db.users.get('tester@example.com');
  assert.equal(stored.role, 'STUDENT');
  assert.equal(stored.isActive, true);
  assert.ok(stored.emailVerifiedAt instanceof Date);
  assert.equal(await bcrypt.compare(password, stored.passwordHash), true);
  assert.equal(db.enrollments.length, 1);

  await assert.rejects(
    () =>
      createVerifiedStudent({
        database: db,
        env: {
          STUDENT_EMAIL: 'taken@example.com',
          STUDENT_PASSWORD: password,
        },
      }),
    (err) => err.code === 'EMAIL_REGISTERED' && err.status === 409,
  );
  assert.equal(db.users.get('taken@example.com').passwordHash, 'unchanged-hash');
});
