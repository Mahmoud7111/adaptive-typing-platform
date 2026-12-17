/**
 * Unit tests for expanded v2 registration validation (`registerSchema`) and
 * `createAuthService().register` persistence/conflict handling.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerSchema, publicUserSchema } from '@typeflow/shared';
import { createAuthService } from '../../src/modules/auth/service.js';
import { publicUser } from '../../src/modules/users/dto.js';

const validBase = {
  name: '  Ada Lovelace  ',
  email: ' ADA@EXAMPLE.COM ',
  password: 'Password123',
  confirmPassword: 'Password123',
};

test('registerSchema enforces required fields and applies safe defaults', () => {
  const parsed = registerSchema.parse({ ...validBase, role: 'ADMIN' });

  assert.equal(parsed.name, 'Ada Lovelace');
  assert.equal(parsed.email, 'ada@example.com');
  assert.equal(parsed.username, undefined);
  assert.equal(parsed.timezone, 'UTC');
  assert.equal(parsed.experienceLevel, 'beginner');
  assert.equal(parsed.targetWpm, 40);
  assert.equal(parsed.dailyGoalMinutes, 10);
  assert.equal(parsed.role, undefined);
});

test('registerSchema accepts valid optional profile fields and normalizes username', () => {
  const parsed = registerSchema.parse({
    ...validBase,
    username: '  Ada_Type-01  ',
    timezone: 'Africa/Cairo',
    experienceLevel: 'advanced',
    targetWpm: 95,
    dailyGoalMinutes: 30,
  });

  assert.equal(parsed.username, 'ada_type-01');
  assert.equal(parsed.timezone, 'Africa/Cairo');
  assert.equal(parsed.experienceLevel, 'advanced');
  assert.equal(parsed.targetWpm, 95);
  assert.equal(parsed.dailyGoalMinutes, 30);

  const blankUsername = registerSchema.parse({
    ...validBase,
    username: '   ',
  });
  assert.equal(blankUsername.username, undefined);
});

test('registerSchema rejects missing name, mismatched confirmPassword, and invalid optional fields', () => {
  assert.equal(
    registerSchema.safeParse({ ...validBase, name: '   ' }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({ ...validBase, confirmPassword: 'Different123' }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({
      name: validBase.name,
      email: validBase.email,
      password: validBase.password,
    }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({ ...validBase, username: 'ab' }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({ ...validBase, username: 'bad name!' }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({ ...validBase, timezone: 'Invalid/Zone' }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({ ...validBase, experienceLevel: 'expert' }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({ ...validBase, targetWpm: 5 }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({ ...validBase, dailyGoalMinutes: 0 }).success,
    false,
  );
});

test('authService.register persists expanded fields and distinguishes username vs email conflicts', async () => {
  const createdRows = [];
  const sentEmails = [];
  const mockDb = {
    user: {
      async create({ data }) {
        createdRows.push(data);
        return {
          id: '11111111-1111-4111-8111-111111111111',
          ...data,
          largeText: false,
          reducedPressure: false,
          xp: 0,
          level: 1,
          streak: 0,
          themePreference: 'system',
          uiLocale: 'en',
        };
      },
    },
    async $transaction(work) {
      return work({
        $queryRaw: async () => [],
        emailToken: {
          deleteMany: async () => ({ count: 0 }),
          create: async () => ({}),
        },
      });
    },
  };

  const service = createAuthService({
    database: mockDb,
    config: { CLIENT_URL: 'http://localhost:5173', JWT_SECRET: 'x'.repeat(32) },
    sendMail: async (mail) => sentEmails.push(mail),
  });

  const payload = registerSchema.parse({
    ...validBase,
    username: 'Ada_01',
    timezone: 'Africa/Cairo',
    experienceLevel: 'intermediate',
    targetWpm: 60,
    dailyGoalMinutes: 15,
  });

  const result = await service.register(payload);
  assert.equal(result.message, 'Check your email to verify your account');
  assert.equal(sentEmails.length, 1);
  assert.equal(createdRows.length, 1);
  assert.equal(createdRows[0].name, 'Ada Lovelace');
  assert.equal(createdRows[0].username, 'ada_01');
  assert.equal(createdRows[0].timezone, 'Africa/Cairo');
  assert.equal(createdRows[0].experienceLevel, 'intermediate');
  assert.equal(createdRows[0].targetWpm, 60);
  assert.equal(createdRows[0].dailyGoalMinutes, 15);
  assert.equal(createdRows[0].role, 'STUDENT');
  assert.equal(createdRows[0].authProvider, 'local');

  // Verify publicUser DTO exposes username and experienceLevel and satisfies publicUserSchema.
  const dto = publicUser({
    id: '11111111-1111-4111-8111-111111111111',
    ...createdRows[0],
    largeText: false,
    reducedPressure: false,
    xp: 0,
    level: 1,
    streak: 0,
    themePreference: 'system',
    uiLocale: 'en',
  });
  assert.equal(dto.username, 'ada_01');
  assert.equal(dto.experienceLevel, 'intermediate');
  publicUserSchema.parse(dto);

  // Username P2002 conflict returns 409 USERNAME_TAKEN.
  const usernameConflictService = createAuthService({
    database: {
      user: {
        async create() {
          throw Object.assign(new Error('Unique constraint failed'), {
            code: 'P2002',
            meta: { target: ['username'] },
          });
        },
      },
    },
    config: { CLIENT_URL: 'http://localhost:5173', JWT_SECRET: 'x'.repeat(32) },
    sendMail: async () => {},
  });
  await assert.rejects(usernameConflictService.register(payload), {
    status: 409,
    code: 'USERNAME_TAKEN',
  });

  // Email P2002 conflict returns 409 EMAIL_REGISTERED.
  const emailConflictService = createAuthService({
    database: {
      user: {
        async create() {
          throw Object.assign(new Error('Unique constraint failed'), {
            code: 'P2002',
            meta: { target: ['email'] },
          });
        },
      },
    },
    config: { CLIENT_URL: 'http://localhost:5173', JWT_SECRET: 'x'.repeat(32) },
    sendMail: async () => {},
  });
  await assert.rejects(emailConflictService.register(payload), {
    status: 409,
    code: 'EMAIL_REGISTERED',
  });
});
