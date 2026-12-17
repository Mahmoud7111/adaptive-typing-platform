/**
 * Shared scheduled-job definitions used by both the local long-running server
 * (`src/server.js`) and the Vercel cron endpoint (`/api/v1/internal/cron`).
 * Keeping one list ensures serverless deployments run the same maintenance
 * and pre-generation work as local development.
 */
import { pregenerateTexts } from './pregenerateTexts.js';
import { purgeKeystrokeLogs } from './purgeKeystrokeLogs.js';
import {
  drainPendingArtifactCleanups,
  PRIVACY_ARTIFACT_CLEANUP_JOB,
} from '../modules/users/deletion.js';

/**
 * Build the scheduled job list for a database/config pair.
 *
 * @param {object} options
 * @param {object} options.database Prisma client shared by job handlers.
 * @param {object} [options.config={}] Server configuration (e.g. `ARTIFACT_DIR`).
 * @returns {Array<{jobName: string, intervalMs: number, execute: Function}>}
 */
export function createScheduledJobs({ database, config = {} }) {
  return [
    {
      jobName: 'purge-keystroke-logs',
      intervalMs: 3_600_000,
      execute: () => purgeKeystrokeLogs(database),
    },
    {
      jobName: PRIVACY_ARTIFACT_CLEANUP_JOB,
      intervalMs: 15 * 60_000,
      execute: ({ checkpoint, saveCheckpoint }) =>
        drainPendingArtifactCleanups({
          checkpoint,
          saveCheckpoint,
          artifactDir: config.ARTIFACT_DIR || null,
        }),
    },
    {
      jobName: 'pregenerate-texts',
      intervalMs: 6 * 3_600_000,
      execute: ({ checkpoint, saveCheckpoint }) =>
        pregenerateTexts({ database, config, checkpoint, saveCheckpoint }),
    },
  ];
}
