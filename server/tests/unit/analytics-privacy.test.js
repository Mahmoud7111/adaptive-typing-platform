/**
 * Unit tests for BE-22: parameterized admin analytics aggregation,
 * zero-denominator handling, audit pseudonymization, and recoverable
 * external artifact cleanup outside database transactions.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, stat, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildAnalyticsReport,
  createAnalyticsService,
} from '../../src/modules/analytics/service.js';
import {
  pseudonymizeAuditLogsForDeletedUser,
  pseudonymizeDeletedUserId,
} from '../../src/modules/admin/audit.js';
import {
  drainPendingArtifactCleanups,
  PRIVACY_ARTIFACT_CLEANUP_JOB,
  runRecoverableArtifactCleanup,
} from '../../src/modules/users/deletion.js';

test('buildAnalyticsReport computes exact known-fixture aggregates without private logs', () => {
  const windowEnd = new Date('2026-12-13T12:00:00.000Z');
  const windowStart = new Date('2026-12-06T12:00:00.000Z');

  const report = buildAnalyticsReport({
    sessions: [
      {
        userId: 'u1',
        mode: 'practice',
        status: 'completed',
        source: 'llm',
        netWpm: 40,
        grossWpm: 44,
        rawAccuracy: 94,
        finalAccuracy: 98,
        result: {
          problemKeys: [
            { key: 'j', errors: 3, attempts: 10 },
            { key: 'k', errors: 1, attempts: 20 },
          ],
        },
      },
      {
        userId: 'u2',
        mode: 'practice',
        status: 'abandoned',
        source: 'fallback',
        netWpm: null,
        grossWpm: null,
        rawAccuracy: null,
        finalAccuracy: null,
        result: null,
      },
      {
        userId: 'u1',
        mode: 'timed',
        status: 'completed',
        source: 'fallback',
        netWpm: 50,
        grossWpm: 52,
        rawAccuracy: 96,
        finalAccuracy: 97,
        result: {
          problemKeys: [
            { key: 'j', errors: 1, attempts: 10 },
          ],
        },
      },
    ],
    windowKey: '7d',
    windowDays: 7,
    windowStart,
    windowEnd,
    sortBy: 'errorRate',
    sortOrder: 'desc',
    page: 1,
    pageSize: 10,
  });

  assert.equal(report.activeUsers.count, 2);
  assert.equal(report.activeUsers.windowDays, 7);
  assert.equal(report.sessions.total, 3);
  assert.deepEqual(report.sessions.byMode, { practice: 2, timed: 1 });
  assert.equal(report.sessions.completionRate, 0.6667);

  assert.equal(report.speedByMode.length, 2);
  assert.deepEqual(report.speedByMode[0], {
    mode: 'practice',
    sessionCount: 1,
    avgNetWpm: 40,
    avgGrossWpm: 44,
    avgRawAccuracy: 94,
    avgFinalAccuracy: 98,
  });
  assert.deepEqual(report.speedByMode[1], {
    mode: 'timed',
    sessionCount: 1,
    avgNetWpm: 50,
    avgGrossWpm: 52,
    avgRawAccuracy: 96,
    avgFinalAccuracy: 97,
  });

  assert.deepEqual(report.problemKeys, [
    { key: 'j', errorCount: 4, attemptCount: 20, errorRate: 0.2 },
    { key: 'k', errorCount: 1, attemptCount: 20, errorRate: 0.05 },
  ]);
  assert.deepEqual(report.generation, {
    totalAssignments: 3,
    aiPassCount: 1,
    fallbackCount: 2,
    aiPassRate: 0.3333,
    fallbackRate: 0.6667,
  });
  assert.deepEqual(report.pagination, { page: 1, pageSize: 10, total: 2 });
});

test('createAnalyticsService enforces ADMIN role, zero denominators, and non-log projection', async () => {
  let capturedQuery = null;
  const database = {
    typingSession: {
      async findMany(query) {
        capturedQuery = query;
        return [];
      },
    },
  };

  const service = createAnalyticsService({
    database,
    now: () => new Date('2026-12-13T00:00:00.000Z'),
  });

  await assert.rejects(
    () => service.getReport({ id: 'student-1', role: 'STUDENT' }, { window: '7d' }),
    (error) => error.status === 403 && error.code === 'FORBIDDEN',
  );

  const empty = await service.getReport({ id: 'admin-1', role: 'ADMIN' }, { window: '30d' });
  assert.equal(empty.activeUsers.count, 0);
  assert.equal(empty.activeUsers.windowDays, 30);
  assert.equal(empty.sessions.completionRate, null);
  assert.equal(empty.generation.aiPassRate, null);
  assert.equal(empty.generation.fallbackRate, null);
  assert.equal(capturedQuery.select.log, undefined);
  assert.equal(capturedQuery.select.text, undefined);
});

test('pseudonymizeAuditLogsForDeletedUser replaces targetId and strips PII keys', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const rows = [
    {
      id: 'audit-1',
      targetId: userId,
      details: {
        email: 'learner@example.com',
        name: 'Learner',
        previousRole: 'STUDENT',
        revokedSessions: 2,
      },
    },
  ];
  const updates = [];
  const tx = {
    adminAuditLog: {
      async findMany({ where }) {
        return rows.filter((row) => row.targetId === where.targetId);
      },
      async update({ where, data }) {
        updates.push({ id: where.id, data });
      },
    },
  };

  const { pseudonym, updatedCount } = await pseudonymizeAuditLogsForDeletedUser(tx, userId);
  assert.equal(updatedCount, 1);
  assert.equal(pseudonym, pseudonymizeDeletedUserId(userId));
  assert.match(pseudonym, /^deleted:[0-9a-f]{16}$/);
  assert.equal(updates[0].data.targetId, pseudonym);
  assert.equal(updates[0].data.details.email, undefined);
  assert.equal(updates[0].data.details.name, undefined);
  assert.equal(updates[0].data.details.previousRole, 'STUDENT');
  assert.equal(updates[0].data.details.revokedSessions, 2);
  assert.equal(updates[0].data.details.pseudonymized, true);
});

test('recoverable artifact cleanup removes local files and defers transient failures to JobRun', async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'typeflow-be22-'));
  try {
    const certDir = path.join(tempRoot, 'certificates');
    const userDir = path.join(tempRoot, 'users', 'user-123');
    await mkdir(certDir, { recursive: true });
    await mkdir(userDir, { recursive: true });
    const pdfPath = path.join(certDir, 'CERT-ABC-123.pdf');
    await writeFile(pdfPath, '%PDF-1.4 dummy');
    await writeFile(path.join(userDir, 'cache.json'), '{}');

    const cleaned = await runRecoverableArtifactCleanup({
      database: {},
      artifactDir: tempRoot,
      artifactManifest: {
        userId: 'user-123',
        certificateCodes: ['CERT-ABC-123'],
        deletedAt: '2026-12-13T12:00:00.000Z',
      },
    });
    assert.equal(cleaned.status, 'cleaned');
    await assert.rejects(() => stat(pdfPath));
    await assert.rejects(() => stat(userDir));

    // Simulate transient storage failure -> deferred into JobRun.checkpoint -> drained later.
    let jobRow = null;
    const mockDb = {
      jobRun: {
        async findUnique({ where }) {
          return jobRow && jobRow.jobName === where.jobName ? jobRow : null;
        },
        async create({ data }) {
          jobRow = { ...data };
          return jobRow;
        },
        async update({ data }) {
          jobRow = { ...jobRow, ...data };
          return jobRow;
        },
      },
    };

    const deferred = await runRecoverableArtifactCleanup({
      database: mockDb,
      artifactManifest: {
        userId: 'user-456',
        certificateCodes: ['CERT-XYZ-999'],
        deletedAt: '2026-12-13T12:05:00.000Z',
      },
      cleanupArtifacts: async () => {
        throw new Error('Transient disk error');
      },
    });
    assert.equal(deferred.status, 'deferred');
    assert.equal(jobRow.jobName, PRIVACY_ARTIFACT_CLEANUP_JOB);
    assert.equal(jobRow.checkpoint.pending.length, 1);

    const drainedCodes = [];
    const drainResult = await drainPendingArtifactCleanups({
      checkpoint: jobRow.checkpoint,
      saveCheckpoint: async (next) => {
        jobRow.checkpoint = next;
      },
      cleanupArtifacts: async (manifest) => {
        drainedCodes.push(...manifest.certificateCodes);
      },
    });
    assert.equal(drainResult.processed, 1);
    assert.equal(drainResult.remaining, 0);
    assert.deepEqual(drainedCodes, ['CERT-XYZ-999']);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});
