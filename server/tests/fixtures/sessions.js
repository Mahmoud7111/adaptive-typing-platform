/**
 * Shared session, account-isolation, and failure-injection fixtures for
 * BE-10 unit and PostgreSQL integration tests (SYS-6, SYS-30–32, SYS-46–49).
 *
 * Every account created through `createIsolatedTestContext` gets a unique UUID
 * email prefix and is cleaned up automatically on teardown so concurrent or
 * sequential test files never share mutable accounts unintentionally.
 */
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createDatabase } from '../../src/db/prisma.js';
import { seedStarter } from '../../src/modules/settings/starter.js';
import { assertLocalDatabase } from '../../../scripts/database-target.js';

export const DEFAULT_TEST_PASSWORD = 'StrongTestPass123!';

export const DEFAULT_TEST_CONFIG = {
  JWT_SECRET: 'test-only-be10-harness-signing-secret-longer-than-32',
  NODE_ENV: 'test',
  CLIENT_URL: 'http://localhost:5173',
};

/**
 * Build a deterministic, valid keystroke submission payload matching `text`.
 *
 * @param {string} text Assigned typing text.
 * @param {object} [options={}] Optional timing/error overrides.
 * @param {number} [options.stepMs=200] Milliseconds between consecutive inserts.
 * @param {number} [options.mistakeIndex=-1] Optional character index to substitute with `mistakeChar`.
 * @param {string} [options.mistakeChar='x'] Replacement character when `mistakeIndex >= 0`.
 * @param {number | null} [options.finishTimeMs=null] Explicit finishTimeMs override (for timed modes).
 * @returns {{ events: Array<object>, finishTimeMs: number }} Canonical submission body.
 */
export function buildTypingSubmission(
  text,
  {
    stepMs = 200,
    mistakeIndex = -1,
    mistakeChar = 'x',
    finishTimeMs = null,
  } = {},
) {
  const chars = [...text];
  const events = chars.map((char, seq) => ({
    seq,
    type: 'insert',
    t: seq * stepMs,
    char: seq === mistakeIndex ? mistakeChar : char,
  }));
  const computedFinish =
    finishTimeMs ?? (events.length > 0 ? events.at(-1).t : 0);

  return {
    events,
    finishTimeMs: computedFinish,
  };
}

/**
 * Build a valid learning-mode submission that includes one pause/resume span
 * and one corrected mistake so replay/raw-accuracy/pause fixtures stay reusable.
 *
 * @param {string} text Assigned text of at least 4 characters.
 * @param {{ stepMs?: number, pauseMs?: number }} [options={}] Timing overrides.
 * @returns {{ events: Array<object>, finishTimeMs: number }} Canonical submission body.
 */
export function buildCorrectedPausedSubmission(
  text,
  { stepMs = 250, pauseMs = 1000 } = {},
) {
  const chars = [...text];
  if (chars.length < 4) {
    throw new Error('Corrected/paused fixture requires at least 4 characters');
  }

  const events = [];
  let seq = 0;
  let t = 0;

  // First character correct at t=0.
  events.push({ seq: seq++, type: 'insert', t, char: chars[0] });
  t += stepMs;

  // Deliberate mistake followed by Backspace and correction on position 1.
  const wrongChar = chars[1] === 'z' ? 'q' : 'z';
  events.push({ seq: seq++, type: 'insert', t, char: wrongChar });
  t += stepMs;
  events.push({ seq: seq++, type: 'backspace', t });
  t += stepMs;
  events.push({ seq: seq++, type: 'insert', t, char: chars[1] });
  t += stepMs;

  // Pause and resume span.
  events.push({ seq: seq++, type: 'pause', t });
  t += pauseMs;
  events.push({ seq: seq++, type: 'resume', t });
  t += stepMs;

  // Complete remaining characters accurately.
  for (let index = 2; index < chars.length; index += 1) {
    events.push({ seq: seq++, type: 'insert', t, char: chars[index] });
    if (index < chars.length - 1) {
      t += stepMs;
    }
  }

  return {
    events,
    finishTimeMs: t,
  };
}

/**
 * Wrap a Prisma client (or transaction client) to inject a deterministic
 * failure on a specific model method call — useful for verifying atomic
 * rollback and retry-safety without mutating production code.
 *
 * @param {object} target Prisma client or transaction proxy.
 * @param {object} options Injection rules.
 * @param {string} options.model Prisma delegate name (e.g. `'typingSession'`).
 * @param {string} options.method Delegate method name (e.g. `'update'`).
 * @param {number} [options.failOnCall=1] 1-based call count on which to throw.
 * @param {Error} [options.error] Custom error instance to throw.
 * @returns {{ proxy: object, getCallCount: () => number }} Wrapped client and call counter.
 */
export function createFailureInjectingClient(
  target,
  {
    model,
    method,
    failOnCall = 1,
    error = new Error(`Injected failure at ${model}.${method}`),
  },
) {
  let calls = 0;

  const wrapDelegate = (delegate) =>
    new Proxy(delegate, {
      get(obj, prop, receiver) {
        const value = Reflect.get(obj, prop, receiver);
        if (prop === method && typeof value === 'function') {
          return (...args) => {
            calls += 1;
            if (calls === failOnCall) {
              return Promise.reject(error);
            }
            return value.apply(obj, args);
          };
        }
        return value;
      },
    });

  const wrapClient = (client) =>
    new Proxy(client, {
      get(obj, prop, receiver) {
        if (prop === model && obj[model]) {
          return wrapDelegate(obj[model]);
        }
        if (prop === '$transaction' && typeof obj.$transaction === 'function') {
          return (fn, txOptions) =>
            obj.$transaction((tx) => fn(wrapClient(tx)), txOptions);
        }
        return Reflect.get(obj, prop, receiver);
      },
    });

  return {
    proxy: wrapClient(target),
    getCallCount: () => calls,
  };
}

/**
 * Provision an isolated test harness against the guarded `typeflow_test`
 * PostgreSQL database. Guarantees positive database identity checks,
 * per-test unique accounts, deterministic controllable clock, and full cleanup.
 *
 * @param {string} suiteTag Short label identifying the calling test suite.
 * @param {Function} run Async callback receiving `{ database, app, createUser, login, advance, now, inbox, config }`.
 */
export async function withIsolatedDatabaseFixture(suiteTag, run) {
  const url = assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test');
  const database = createDatabase(url);
  const runId = randomUUID();
  const createdUserIds = [];
  const inbox = [];
  let currentInstant = new Date('2026-12-08T12:00:00.000Z');

  // Positive live-database identity check before any writes occur (BE-10).
  const [identity] = await database.$queryRaw`SELECT current_database() AS name`;
  if (identity?.name !== 'typeflow_test') {
    await database.$disconnect();
    throw new Error(`Refused non-test database: ${identity?.name}`);
  }

  const app = createApp({
    database,
    clientUrl: DEFAULT_TEST_CONFIG.CLIENT_URL,
    config: DEFAULT_TEST_CONFIG,
    now: () => currentInstant,
    random: () => 0.15,
    sendMail: async (mail) => {
      inbox.push(mail);
    },
  });

  async function createUser({
    role = 'STUDENT',
    name = 'Isolated Learner',
    emailVerified = true,
    isActive = true,
    timezone = 'UTC',
    targetWpm = 40,
    password = DEFAULT_TEST_PASSWORD,
  } = {}) {
    const email = `${suiteTag}-${runId}-${createdUserIds.length}@example.test`;
    const user = await database.user.create({
      data: {
        email,
        name,
        role,
        isActive,
        timezone,
        targetWpm,
        passwordHash: await bcrypt.hash(password, 4),
        emailVerifiedAt: emailVerified ? currentInstant : null,
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  async function login(user, password = DEFAULT_TEST_PASSWORD) {
    const agent = request.agent(app);
    const response = await agent
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    return {
      agent,
      csrfToken: response.body.csrfToken,
      user: response.body.user,
    };
  }

  try {
    await seedStarter(database);
    return await run({
      database,
      app,
      config: DEFAULT_TEST_CONFIG,
      inbox,
      now: () => currentInstant,
      advance: (ms) => {
        currentInstant = new Date(currentInstant.getTime() + ms);
      },
      createUser,
      login,
    });
  } finally {
    if (createdUserIds.length > 0) {
      await database.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await database.$disconnect();
  }
}
