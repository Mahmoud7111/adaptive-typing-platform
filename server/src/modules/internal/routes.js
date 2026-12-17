/**
 * Internal operations routes protected by the `CRON_SECRET` bearer token.
 * Vercel Cron invokes `GET /api/v1/internal/cron`; the endpoint runs each
 * durable JobRun once per invocation and lets existing lease/checkpoint logic
 * skip work that is not due or already claimed by another worker.
 */
import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { createJobRunner } from '../../jobs/runner.js';
import { createScheduledJobs } from '../../jobs/scheduled.js';

/**
 * Check the Authorization header against the configured cron secret using a
 * constant-time comparison so token length/content are not leaked via timing.
 *
 * @param {import('express').Request} request Incoming request.
 * @param {string} expectedSecret Configured `CRON_SECRET` value.
 * @returns {boolean} True when the request carries the matching bearer token.
 */
function hasValidCronAuthorization(request, expectedSecret) {
  const match = /^Bearer\s+(.+)$/.exec(request.get('authorization') ?? '');
  if (!match) return false;

  const provided = Buffer.from(match[1], 'utf8');
  const expected = Buffer.from(expectedSecret, 'utf8');
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

/**
 * Keep the cron response small and secret-free while still reporting useful
 * counters for each job outcome.
 *
 * @param {string} jobName Stable job identifier.
 * @param {object} outcome Result returned by `createJobRunner().runJob`.
 * @returns {object} Sanitized per-job summary safe to return over HTTP.
 */
function summarizeJobOutcome(jobName, outcome) {
  if (outcome.skipped) {
    return { jobName, skipped: true };
  }

  if (!outcome.ok) {
    return {
      jobName,
      skipped: false,
      ok: false,
      attempts: outcome.attempts,
      errorSummary: outcome.errorSummary,
    };
  }

  const result = outcome.result ?? {};
  const counterKeys = [
    'count',
    'deletedLogsCount',
    'deletedCacheCount',
    'processed',
    'remaining',
    'totalSpecs',
    'generatedCount',
    'skippedCachedCount',
  ];
  const counters = {};
  for (const key of counterKeys) {
    if (typeof result[key] === 'number') counters[key] = result[key];
  }

  return {
    jobName,
    skipped: false,
    ok: true,
    attempts: outcome.attempts,
    ...counters,
  };
}

/**
 * Mounts `/internal` routes (mounted under `/api/v1`).
 *
 * @param {object} deps Shared server dependencies (`database`, `config`).
 * @returns {import('express').Router}
 */
export function internalRoutes(deps) {
  const router = Router();

  router.get('/cron', async (request, response) => {
    const expectedSecret = deps.config?.CRON_SECRET ?? '';
    if (!expectedSecret) {
      response.status(503).json({ error: { code: 'CRON_NOT_CONFIGURED' } });
      return;
    }

    if (!hasValidCronAuthorization(request, expectedSecret)) {
      response.status(401).json({ error: { code: 'UNAUTHORIZED' } });
      return;
    }

    const runner = createJobRunner({ database: deps.database });
    const jobs = createScheduledJobs({
      database: deps.database,
      config: deps.config,
    });
    const summaries = [];

    for (const job of jobs) {
      const outcome = await runner.runJob(job.jobName, {
        intervalMs: job.intervalMs,
        execute: job.execute,
      });
      summaries.push(summarizeJobOutcome(job.jobName, outcome));
    }

    response.json({ jobs: summaries });
  });

  return router;
}
