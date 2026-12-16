/**
 * PostgreSQL integration tests for BE-17: durable JobRun claims/leases,
 * overdue catch-up, checkpointed retries, raw-log expiry without result loss,
 * and version-compatible text pre-generation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { createDatabase } from '../../src/db/prisma.js';
import { assertLocalDatabase } from '../../../scripts/database-target.js';
import { seedStarter } from '../../src/modules/settings/starter.js';
import { createJobRunner } from '../../src/jobs/runner.js';
import { purgeKeystrokeLogs } from '../../src/jobs/purgeKeystrokeLogs.js';
import { pregenerateTexts } from '../../src/jobs/pregenerateTexts.js';

const stamp = randomUUID();
let seq = 0;

async function withJobFixture(run) {
  const database = createDatabase(assertLocalDatabase(process.env.DATABASE_URL, 'typeflow_test'));
  const prefix = `be17-${stamp}-${seq++}`;
  const jobNames = [];
  const emails = [];

  try {
    await seedStarter(database);
    await run({ database, prefix, jobNames, emails });
  } finally {
    if (jobNames.length > 0) {
      await database.jobRun.deleteMany({ where: { jobName: { in: jobNames } } });
    }
    if (emails.length > 0) {
      await database.user.deleteMany({ where: { email: { in: emails } } });
    }
    await database.$disconnect();
  }
}

test('concurrent workers claim JobRun exclusively and reclaim expired leases after crash', async () =>
  withJobFixture(async ({ database, prefix, jobNames }) => {
    const jobName = `${prefix}-concurrent`;
    jobNames.push(jobName);
    const currentTime = new Date('2026-12-10T12:00:00.000Z');

    const workerA = createJobRunner({
      database,
      now: () => currentTime,
      workerId: `${prefix}-a`,
      leaseMs: 60_000,
    });
    const workerB = createJobRunner({
      database,
      now: () => currentTime,
      workerId: `${prefix}-b`,
      leaseMs: 60_000,
    });

    let executionCount = 0;
    const [resA, resB] = await Promise.all([
      workerA.runJob(jobName, {
        intervalMs: 3_600_000,
        execute: async () => {
          executionCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 40));
          return { done: true };
        },
      }),
      workerB.runJob(jobName, {
        intervalMs: 3_600_000,
        execute: async () => {
          executionCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 40));
          return { done: true };
        },
      }),
    ]);

    assert.equal(executionCount, 1);
    const outcomes = [resA, resB];
    assert.equal(outcomes.filter((r) => !r.skipped && r.ok).length, 1);
    assert.equal(outcomes.filter((r) => r.skipped).length, 1);

    // Simulate a crashed worker holding an expired lease; a fresh worker reclaims it.
    await database.jobRun.update({
      where: { jobName },
      data: {
        status: 'running',
        claimOwner: 'crashed-worker',
        claimExpiresAt: new Date(currentTime.getTime() - 1000),
        nextRunAt: new Date(currentTime.getTime() - 1000),
      },
    });

    const recovered = await workerB.runJob(jobName, {
      intervalMs: 3_600_000,
      execute: async () => ({ recovered: true }),
    });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.skipped, false);
  }));

test('overdue JobRun catches up, retries with checkpoint, and sanitizes errors', async () =>
  withJobFixture(async ({ database, prefix, jobNames }) => {
    const jobName = `${prefix}-overdue`;
    jobNames.push(jobName);
    const now = new Date('2026-12-10T12:00:00.000Z');

    await database.jobRun.create({
      data: {
        jobName,
        status: 'idle',
        nextRunAt: new Date(now.getTime() - 7_200_000),
        checkpoint: { step: 1 },
      },
    });

    const runner = createJobRunner({
      database,
      now: () => now,
      workerId: `${prefix}-worker`,
      maxRetries: 1,
      logger: { error: () => {} },
    });

    const steps = [];
    const result = await runner.runJob(jobName, {
      intervalMs: 3_600_000,
      execute: async ({ checkpoint, saveCheckpoint }) => {
        steps.push(checkpoint.step);
        if (checkpoint.step === 1) {
          await saveCheckpoint({ step: 2 });
          throw Object.assign(new Error('Transient failure with gsk_secret_token_xyz'), { code: 'ECONNRESET' });
        }
        return { checkpoint: { step: 3 } };
      },
    });

    assert.equal(result.ok, true);
    assert.equal(result.attempts, 2);
    assert.deepEqual(steps, [1, 2]);
    const row = await database.jobRun.findUnique({ where: { jobName } });
    assert.equal(row.status, 'idle');
    assert.deepEqual(row.checkpoint, { step: 3 });
    assert.equal(row.lastErrorSummary, null);
  }));

test('purgeKeystrokeLogs expires raw logs and stale cache while keeping TypingSession results and payloadHash', async () =>
  withJobFixture(async ({ database, prefix, emails }) => {
    const email = `${prefix}@example.test`;
    emails.push(email);
    const user = await database.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash('StrongPass123', 10),
        emailVerifiedAt: new Date(),
        role: 'STUDENT',
      },
    });

    const now = new Date('2026-12-10T12:00:00.000Z');
    const session = await database.typingSession.create({
      data: {
        userId: user.id,
        mode: 'practice',
        text: 'fall flask sad lad',
        source: 'fallback',
        status: 'completed',
        rules: { scoringVersion: 'replay-v1' },
        settingsId: 'teammate-migration-v1',
        startedAt: new Date(now.getTime() - 60_000),
        expiresAt: new Date(now.getTime() + 3_600_000),
        completedAt: now,
        netWpm: 42,
        rawAccuracy: 98,
        finalAccuracy: 99,
        xpEarned: 100,
        payloadHash: 'hash-retained-123',
        result: { netWpm: 42 },
      },
    });

    await database.keystrokeLog.create({
      data: {
        sessionId: session.id,
        events: [{ seq: 0, type: 'insert', t: 0, char: 'f' }],
        expiresAt: new Date(now.getTime() - 1000),
      },
    });

    const expiredCacheKey = `${prefix}-expired-cache`;
    await database.practiceText.create({
      data: {
        cacheKey: expiredCacheKey,
        text: 'stale cached text',
        source: 'fallback',
        specVersion: '1',
        contentVersion: 'content-v1',
        validationVersion: 'content-validation-v1',
        settingsVersion: 'teammate-migration-v1',
        cacheVersion: '1',
        spec: {},
        relaxations: [],
        expiresAt: new Date(now.getTime() - 1000),
      },
    });

    const purged = await purgeKeystrokeLogs(database, now);
    assert.ok(purged.deletedLogsCount >= 1);
    assert.ok(purged.deletedCacheCount >= 1);

    const logAfter = await database.keystrokeLog.findUnique({ where: { sessionId: session.id } });
    assert.equal(logAfter, null);

    const retainedSession = await database.typingSession.findUnique({ where: { id: session.id } });
    assert.equal(retainedSession.payloadHash, 'hash-retained-123');
    assert.equal(retainedSession.netWpm, 42);
    assert.deepEqual(retainedSession.result, { netWpm: 42 });
  }));

test('pregenerateTexts generates validated version-compatible cache entries and skips cached specs on repeat', async () =>
  withJobFixture(async ({ database, prefix, jobNames }) => {
    const jobName = `${prefix}-pregen`;
    jobNames.push(jobName);
    const runner = createJobRunner({ database, workerId: `${prefix}-pregen-worker` });

    const first = await runner.runJob(jobName, {
      force: true,
      execute: ({ checkpoint, saveCheckpoint }) =>
        pregenerateTexts({ database, config: { LLM_PROVIDER: 'none' }, checkpoint, saveCheckpoint }),
    });
    assert.equal(first.ok, true);
    assert.ok(first.result.totalSpecs > 0);
    assert.equal(first.result.generatedCount + first.result.skippedCachedCount, first.result.totalSpecs);

    const second = await runner.runJob(jobName, {
      force: true,
      execute: ({ checkpoint, saveCheckpoint }) =>
        pregenerateTexts({ database, config: { LLM_PROVIDER: 'none' }, checkpoint, saveCheckpoint }),
    });
    assert.equal(second.ok, true);
    assert.equal(second.result.generatedCount, 0);
    assert.equal(second.result.skippedCachedCount, second.result.totalSpecs);
  }));
