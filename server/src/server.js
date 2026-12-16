import dns from 'node:dns';
import { loadEnvironment } from './config/env.js';
import { createDatabase } from './db/prisma.js';
import { createApp } from './app.js';
import { createJobRunner } from './jobs/runner.js';
import { purgeKeystrokeLogs } from './jobs/purgeKeystrokeLogs.js';
import { pregenerateTexts } from './jobs/pregenerateTexts.js';
import {
  drainPendingArtifactCleanups,
  PRIVACY_ARTIFACT_CLEANUP_JOB,
} from './modules/users/deletion.js';

// Prefer IPv4 so outbound LLM fetch calls do not stall on broken IPv6 routes.
dns.setDefaultResultOrder('ipv4first');

const env = loadEnvironment();
const database = createDatabase(env.DATABASE_URL);
const jobRunner = createJobRunner({ database });
const stopJobs = jobRunner.startScheduledJobs([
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
        artifactDir: env.ARTIFACT_DIR ?? null,
      }),
  },
  {
    jobName: 'pregenerate-texts',
    intervalMs: 6 * 3_600_000,
    execute: ({ checkpoint, saveCheckpoint }) =>
      pregenerateTexts({ database, config: env, checkpoint, saveCheckpoint }),
  },
]);
const server = createApp({ database, clientUrl: env.CLIENT_URL, config: env }).listen(env.PORT, '127.0.0.1', () => {
  console.log(`TypeFlow API listening at http://localhost:${env.PORT}`);
});
server.on('error', async error => {
  stopJobs();
  console.error(`Server failed to listen: ${error.code ?? 'UNKNOWN'}`);
  await database.$disconnect();
  process.exitCode = 1;
});
let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    stopJobs();
    const timeout = setTimeout(() => process.exit(1), 10000);
    timeout.unref();
    server.close(async () => {
      await database.$disconnect();
      clearTimeout(timeout);
    });
  });
}
