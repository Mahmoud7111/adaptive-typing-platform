/**
 * Durable, database-backed job runner for maintenance and pre-generation tasks (SYS-52).
 * Coordinates concurrent workers with lease claims, catches up overdue jobs after
 * downtime, checkpoints incremental progress, and records sanitized error summaries.
 */
import { randomUUID } from 'node:crypto';

/**
 * Strip URLs, bearer tokens, API keys, and multiline stack details from error text
 * so JobRun failure summaries never leak credentials or raw logs.
 * @param {unknown} error Caught error object or message.
 * @returns {string} Bounded, sanitized error summary.
 */
export function sanitizeJobError(error) {
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/i.test(error.code)
    ? error.code
    : (error?.name && typeof error.name === 'string' ? error.name : 'JOB_FAILED');

  const rawMessage = typeof error?.message === 'string' ? error.message : '';
  const cleaned = rawMessage
    .replace(/https?:\/\/\S+/gi, '[redacted-url]')
    .replace(/\b(Bearer\s+)?(sk|gsk|AIza)[A-Za-z0-9_-]{6,}/g, '[redacted-secret]')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 120);

  return cleaned ? `${code}: ${cleaned}` : code;
}

/**
 * Create a durable job coordinator backed by the Prisma JobRun table.
 * @param {object} options
 * @param {object} options.database Prisma client with `jobRun`.
 * @param {Function} [options.now] Clock returning Date.
 * @param {string} [options.workerId] Unique identifier for this worker process.
 * @param {number} [options.leaseMs] Claim lease duration in milliseconds.
 * @param {number} [options.maxRetries] Maximum retries after initial attempt fails.
 * @param {object} [options.logger] Logger for sanitized operational messages.
 * @returns {object} Job claim, execution, and scheduling helpers.
 */
export function createJobRunner({
  database,
  now = () => new Date(),
  workerId = randomUUID(),
  leaseMs = 5 * 60 * 1000,
  maxRetries = 2,
  logger = console,
} = {}) {
  async function claimJob(jobName, { force = false } = {}) {
    const currentTime = now();
    // Use INSERT ... ON CONFLICT DO NOTHING when available so concurrent workers
    // never race on Prisma's non-atomic upsert when creating a new JobRun row.
    if (database.jobRun.createMany) {
      await database.jobRun.createMany({
        data: [{
          jobName,
          status: 'idle',
          nextRunAt: currentTime,
        }],
        skipDuplicates: true,
      });
    } else {
      try {
        await database.jobRun.upsert({
          where: { jobName },
          update: {},
          create: {
            jobName,
            status: 'idle',
            nextRunAt: currentTime,
          },
        });
      } catch (error) {
        if (error?.code !== 'P2002') throw error;
      }
    }

    const claimed = await database.jobRun.updateMany({
      where: {
        jobName,
        ...(force ? {} : { nextRunAt: { lte: currentTime } }),
        OR: [
          { claimOwner: null },
          { claimExpiresAt: { lte: currentTime } },
        ],
      },
      data: {
        status: 'running',
        claimOwner: workerId,
        claimExpiresAt: new Date(currentTime.getTime() + leaseMs),
        lastStartedAt: currentTime,
      },
    });

    if (claimed.count !== 1) return null;
    return database.jobRun.findUnique({ where: { jobName } });
  }

  async function saveCheckpoint(jobName, checkpoint) {
    await database.jobRun.updateMany({
      where: { jobName, claimOwner: workerId },
      data: { checkpoint },
    });
  }

  return {
    workerId,
    claimJob,

    /**
     * Claim and run a job with bounded retries, checkpoint persistence, and
     * sanitized failure recording. Skips safely if another worker holds the lease.
     * @param {string} jobName Stable job identifier.
     * @param {object} options
     * @param {number} [options.intervalMs] Delay until next scheduled run after success.
     * @param {Function} options.execute Async job handler receiving `{ checkpoint, saveCheckpoint }`.
     * @param {boolean} [options.force] Run immediately even if `nextRunAt` is in the future.
     * @returns {Promise<object>} Execution summary.
     */
    async runJob(jobName, { intervalMs = 3_600_000, execute, force = false }) {
      const claimed = await claimJob(jobName, { force });
      if (!claimed) {
        return { skipped: true, reason: 'not_due_or_claimed' };
      }

      let currentCheckpoint = claimed.checkpoint ?? null;
      let attempts = 0;
      let lastError = null;

      while (attempts <= maxRetries) {
        attempts += 1;
        try {
          const result = await execute({
            checkpoint: currentCheckpoint,
            saveCheckpoint: async (nextCheckpoint) => {
              currentCheckpoint = nextCheckpoint;
              await saveCheckpoint(jobName, nextCheckpoint);
            },
          });

          const completedAt = now();
          const finalCheckpoint = result?.checkpoint !== undefined
            ? result.checkpoint
            : currentCheckpoint;

          await database.jobRun.updateMany({
            where: { jobName, claimOwner: workerId },
            data: {
              status: 'idle',
              claimOwner: null,
              claimExpiresAt: null,
              lastCompletedAt: completedAt,
              nextRunAt: new Date(completedAt.getTime() + intervalMs),
              consecutiveFailures: 0,
              lastErrorSummary: null,
              ...(finalCheckpoint !== null ? { checkpoint: finalCheckpoint } : {}),
            },
          });

          return { skipped: false, ok: true, attempts, result };
        } catch (error) {
          lastError = error;
          if (error?.retryable === false || attempts > maxRetries) {
            break;
          }
        }
      }

      const failedAt = now();
      const summary = sanitizeJobError(lastError);
      const nextFailures = (claimed.consecutiveFailures ?? 0) + 1;
      const backoffMs = Math.min(intervalMs, 60_000 * (2 ** Math.min(nextFailures - 1, 5)));

      await database.jobRun.updateMany({
        where: { jobName, claimOwner: workerId },
        data: {
          status: 'failed',
          claimOwner: null,
          claimExpiresAt: null,
          nextRunAt: new Date(failedAt.getTime() + backoffMs),
          consecutiveFailures: nextFailures,
          lastErrorSummary: summary,
          ...(currentCheckpoint !== null ? { checkpoint: currentCheckpoint } : {}),
        },
      });

      logger.error(`Job ${jobName} failed after ${attempts} attempt(s): ${summary}`);
      return { skipped: false, ok: false, attempts, errorSummary: summary };
    },

    /**
     * Run an immediate catch-up pass for overdue jobs on startup, then poll
     * periodically on an unref'd interval until stopped.
     * @param {Array<{jobName: string, intervalMs: number, execute: Function}>} jobs
     * @param {{pollMs?: number}} [options]
     * @returns {Function} Stop callback to clear the interval timer.
     */
    startScheduledJobs(jobs, { pollMs = 60_000 } = {}) {
      const runPass = async () => {
        for (const job of jobs) {
          try {
            await this.runJob(job.jobName, {
              intervalMs: job.intervalMs,
              execute: job.execute,
            });
          } catch (error) {
            logger.error(`Job runner pass error for ${job.jobName}: ${sanitizeJobError(error)}`);
          }
        }
      };

      void runPass();
      const timer = setInterval(() => {
        void runPass();
      }, pollMs);
      timer.unref();
      return () => clearInterval(timer);
    },
  };
}
