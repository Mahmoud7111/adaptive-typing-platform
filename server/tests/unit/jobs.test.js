/**
 * Unit tests for BE-17: sanitized job errors, bounded retries, checkpoint
 * resumption, and overdue catch-up scheduling without leaking secrets.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createJobRunner, sanitizeJobError } from '../../src/jobs/runner.js';

function createMemoryJobDb() {
  const rows = new Map();
  return {
    rows,
    jobRun: {
      async upsert({ where, create }) {
        if (!rows.has(where.jobName)) {
          rows.set(where.jobName, {
            jobName: create.jobName,
            status: create.status ?? 'idle',
            claimOwner: null,
            claimExpiresAt: null,
            lastStartedAt: null,
            lastCompletedAt: null,
            nextRunAt: create.nextRunAt ?? new Date(),
            checkpoint: null,
            consecutiveFailures: 0,
            lastErrorSummary: null,
          });
        }
        return rows.get(where.jobName);
      },
      async findUnique({ where }) {
        return rows.get(where.jobName) ?? null;
      },
      async updateMany({ where, data }) {
        const row = rows.get(where.jobName);
        if (!row) return { count: 0 };
        if (where.claimOwner !== undefined && row.claimOwner !== where.claimOwner) {
          return { count: 0 };
        }
        if (where.nextRunAt?.lte && !(row.nextRunAt <= where.nextRunAt.lte)) {
          return { count: 0 };
        }
        if (where.OR) {
          const claimOk = row.claimOwner === null
            || (row.claimExpiresAt && row.claimExpiresAt <= where.OR[1].claimExpiresAt.lte);
          if (!claimOk) return { count: 0 };
        }
        Object.assign(row, data);
        return { count: 1 };
      },
    },
  };
}

test('sanitizeJobError strips secrets, URLs, and multiline stacks', () => {
  const summary = sanitizeJobError(
    Object.assign(
      new Error('Failed calling https://api.groq.com/v1 with Bearer gsk_supersecret123456\nat line 42'),
      { code: 'PROVIDER_ERROR' },
    ),
  );
  assert.equal(summary.includes('gsk_supersecret'), false);
  assert.equal(summary.includes('api.groq.com'), false);
  assert.equal(summary.includes('\n'), false);
  assert.match(summary, /^PROVIDER_ERROR:/);
});

test('createJobRunner bounds retries, persists sanitized error summary, and releases claim', async () => {
  const db = createMemoryJobDb();
  const logged = [];
  const runner = createJobRunner({
    database: db,
    now: () => new Date('2026-12-10T10:00:00.000Z'),
    workerId: 'worker-a',
    maxRetries: 2,
    logger: { error: (msg) => logged.push(msg) },
  });

  let executions = 0;
  const outcome = await runner.runJob('test-retry-job', {
    intervalMs: 600_000,
    execute: async () => {
      executions += 1;
      const err = new Error('Timeout reaching https://example.com with sk-secret123456');
      err.code = 'ETIMEDOUT';
      throw err;
    },
  });

  assert.equal(outcome.ok, false);
  assert.equal(executions, 3);
  const row = db.rows.get('test-retry-job');
  assert.equal(row.status, 'failed');
  assert.equal(row.claimOwner, null);
  assert.equal(row.consecutiveFailures, 1);
  assert.equal(row.lastErrorSummary.includes('sk-secret123456'), false);
  assert.equal(logged.length, 1);
  assert.equal(logged[0].includes('sk-secret123456'), false);
});

test('createJobRunner resumes interrupted checkpoint on retry and catches up overdue jobs', async () => {
  const db = createMemoryJobDb();
  db.rows.set('overdue-job', {
    jobName: 'overdue-job',
    status: 'idle',
    claimOwner: null,
    claimExpiresAt: null,
    nextRunAt: new Date('2026-12-10T08:00:00.000Z'),
    checkpoint: { cursor: 1 },
    consecutiveFailures: 0,
    lastErrorSummary: null,
  });

  const runner = createJobRunner({
    database: db,
    now: () => new Date('2026-12-10T10:00:00.000Z'),
    workerId: 'worker-catchup',
    maxRetries: 1,
    logger: { error: () => {} },
  });

  const seenCheckpoints = [];
  const stop = runner.startScheduledJobs(
    [
      {
        jobName: 'overdue-job',
        intervalMs: 3_600_000,
        execute: async ({ checkpoint, saveCheckpoint }) => {
          seenCheckpoints.push(checkpoint);
          if (seenCheckpoints.length === 1) {
            await saveCheckpoint({ cursor: 2 });
            throw new Error('transient');
          }
          return { checkpoint: { cursor: 3 } };
        },
      },
    ],
    { pollMs: 60_000 },
  );

  // Wait a microtask tick for the immediate startup pass to finish.
  await new Promise((resolve) => setTimeout(resolve, 25));
  stop();

  assert.deepEqual(seenCheckpoints, [{ cursor: 1 }, { cursor: 2 }]);
  const row = db.rows.get('overdue-job');
  assert.equal(row.status, 'idle');
  assert.deepEqual(row.checkpoint, { cursor: 3 });
  assert.equal(row.nextRunAt.toISOString(), '2026-12-10T11:00:00.000Z');
});
