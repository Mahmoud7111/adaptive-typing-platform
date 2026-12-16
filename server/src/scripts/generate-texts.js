/**
 * Runnable CLI command for durable, checkpointed text pre-generation (SYS-28, SYS-52).
 * Coordinates through JobRun claims so concurrent executions cannot duplicate work.
 */
import dns from 'node:dns';
import { loadEnvironment } from '../config/env.js';
import { createDatabase } from '../db/prisma.js';
import { createJobRunner } from '../jobs/runner.js';
import { pregenerateTexts } from '../jobs/pregenerateTexts.js';

dns.setDefaultResultOrder('ipv4first');

const config = loadEnvironment();
const database = createDatabase(config.DATABASE_URL);
const runner = createJobRunner({ database });

try {
  const outcome = await runner.runJob('pregenerate-texts', {
    intervalMs: 6 * 3_600_000,
    force: true,
    execute: ({ checkpoint, saveCheckpoint }) =>
      pregenerateTexts({ database, config, checkpoint, saveCheckpoint }),
  });

  if (outcome.skipped) {
    console.log('Pre-generation skipped: another worker holds the active claim.');
  } else if (outcome.ok) {
    console.log(
      `Pre-generation completed: ${outcome.result.generatedCount} generated, `
      + `${outcome.result.skippedCachedCount} cached/skipped (${outcome.result.totalSpecs} total specs).`,
    );
  } else {
    console.error(`Pre-generation failed: ${outcome.errorSummary}`);
    process.exitCode = 1;
  }
} finally {
  await database.$disconnect();
}
