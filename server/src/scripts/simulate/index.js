/**
 * CLI entrypoint for `npm run simulate` (BE-23, SRS §15).
 *
 * Usage examples:
 *   npm run simulate
 *   npm run simulate -- --seeds=101,202,303 --budget=24 --profile-set=reporting
 *   npm run simulate -- --json
 */

import process from 'node:process';
import {
  DEFAULT_EVALUATION_SEEDS,
  formatEvaluationMarkdown,
  runEvaluationSuite,
} from './assessment.js';

function parseArgs(argv) {
  const options = {
    profileSet: 'reporting',
    seeds: [...DEFAULT_EVALUATION_SEEDS],
    sessionsBudget: 24,
    targetWpm: 40,
    json: false,
  };

  for (const arg of argv) {
    if (arg === '--json') {
      options.json = true;
    } else if (arg.startsWith('--profile-set=')) {
      const value = arg.slice('--profile-set='.length);
      if (value === 'reporting' || value === 'tuning') {
        options.profileSet = value;
      }
    } else if (arg.startsWith('--seeds=')) {
      const parsed = arg
        .slice('--seeds='.length)
        .split(',')
        .map((token) => Number.parseInt(token.trim(), 10))
        .filter((num) => Number.isFinite(num) && num > 0);
      if (parsed.length > 0) {
        options.seeds = parsed;
      }
    } else if (arg.startsWith('--budget=')) {
      const parsed = Number.parseInt(arg.slice('--budget='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        options.sessionsBudget = parsed;
      }
    } else if (arg.startsWith('--target-wpm=')) {
      const parsed = Number.parseInt(arg.slice('--target-wpm='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        options.targetWpm = parsed;
      }
    }
  }

  return options;
}

const options = parseArgs(process.argv.slice(2));
const report = runEvaluationSuite(options);

if (options.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(formatEvaluationMarkdown(report));
}
