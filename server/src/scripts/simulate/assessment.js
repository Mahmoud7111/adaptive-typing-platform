/**
 * Common held-out assessment and multi-seed statistical aggregation (BE-23, SRS §15).
 *
 * Evaluates both `adaptive` and `fixed` policies on the exact same unseen held-out
 * passage covering all 26 English letters, reporting mean, standard deviation, min/max,
 * and 95% confidence interval half-widths across multiple random seeds.
 */

import { scoreSession } from '../../modules/scoring/scoreSession.js';
import {
  DEFAULT_LATENCY_CUTOFF_MS,
  DEFAULT_TARGET_WPM,
  calculateTargetLatencyMs,
} from '../../modules/adaptive/defaults.js';
import {
  ALPHABET_KEYS,
  REPORTING_PROFILES,
  SIMULATION_CONFIG_VERSION,
  TUNING_PROFILES,
  createSeededRng,
  simulateTypingEvents,
} from './typists.js';
import { runPolicySimulation } from './policies.js';

/**
 * Unseen held-out assessment passage covering every letter a–z multiple times.
 * Never used during practice generation.
 */
export const HELD_OUT_ASSESSMENT_TEXT =
  'pack my box with five dozen liquor jugs sphinx of black quartz judge my vow ' +
  'the quick brown fox jumps over a lazy dog bright vixens jump dozy fowl quack';

/** Default multi-seed suite for reproducible BE-23 reporting. */
export const DEFAULT_EVALUATION_SEEDS = Object.freeze([
  101, 202, 303, 404, 505, 606, 707, 808,
]);

/**
 * Computes descriptive statistics and approximate 95% CI half-width for a numeric array.
 *
 * @param {Array<number>} values Numeric observations.
 * @returns {{ n: number, mean: number, sd: number, min: number, max: number, ci95HalfWidth: number }}
 */
export function summarizeSeries(values) {
  const n = values.length;
  if (n === 0) {
    return { n: 0, mean: 0, sd: 0, min: 0, max: 0, ci95HalfWidth: 0 };
  }
  const mean = values.reduce((sum, v) => sum + v, 0) / n;
  const variance =
    n > 1
      ? values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1)
      : 0;
  const sd = Math.sqrt(variance);
  const ci95HalfWidth = n > 1 ? 1.96 * (sd / Math.sqrt(n)) : 0;

  return {
    n,
    mean,
    sd,
    min: Math.min(...values),
    max: Math.max(...values),
    ci95HalfWidth,
  };
}

/**
 * Evaluates a trained latent learner on the common held-out assessment passage
 * without mutating latent skill (`learn: false`).
 *
 * @param {object} learner Latent learner state after training budget.
 * @param {number} seed Deterministic assessment seed.
 * @param {number} [targetWpm=DEFAULT_TARGET_WPM] Target WPM for weak-key threshold.
 * @returns {object} Held-out official metrics and latent skill diagnostics.
 */
export function evaluateHeldOutAssessment(
  learner,
  seed,
  targetWpm = DEFAULT_TARGET_WPM,
) {
  const evalRng = createSeededRng(seed * 131 + 17);
  const { events, finishTimeMs } = simulateTypingEvents(
    HELD_OUT_ASSESSMENT_TEXT,
    learner,
    evalRng,
    { difficulty: 1, learn: false },
  );

  const scored = scoreSession({
    text: HELD_OUT_ASSESSMENT_TEXT,
    events,
    finishTimeMs,
    rules: {
      mode: 'practice',
      pauseAllowed: true,
      latencyCutoffMs: DEFAULT_LATENCY_CUTOFF_MS,
      targetWpm,
    },
  });

  const targetLatencyMs = calculateTargetLatencyMs(targetWpm);
  const weakThresholdMs = targetLatencyMs * 1.2;
  const latentLatencies = ALPHABET_KEYS.map((key) => learner.skills[key].latencyMs);
  const weakKeysRemaining = ALPHABET_KEYS.filter(
    (key) =>
      learner.skills[key].latencyMs > weakThresholdMs ||
      learner.skills[key].errorProb > 0.03,
  ).length;

  return {
    netWpm: scored.metrics.netWpm,
    grossWpm: scored.metrics.grossWpm,
    rawAccuracy: scored.metrics.rawAccuracy,
    finalAccuracy: scored.metrics.finalAccuracy,
    weakKeysRemaining,
    meanLatentLatencyMs:
      latentLatencies.reduce((sum, v) => sum + v, 0) / latentLatencies.length,
  };
}

/**
 * Runs the complete multi-seed adaptive vs fixed evaluation suite.
 *
 * @param {object} [options={}]
 * @param {'reporting'|'tuning'} [options.profileSet='reporting'] Which disjoint profile set to run.
 * @param {Array<number>} [options.seeds=DEFAULT_EVALUATION_SEEDS] Seeds to evaluate.
 * @param {number} [options.sessionsBudget=24] Equal sessions budget per policy.
 * @param {number} [options.targetWpm=DEFAULT_TARGET_WPM] Target WPM.
 * @returns {object} Structured reproducible evaluation report.
 */
export function runEvaluationSuite({
  profileSet = 'reporting',
  seeds = [...DEFAULT_EVALUATION_SEEDS],
  sessionsBudget = 24,
  targetWpm = DEFAULT_TARGET_WPM,
} = {}) {
  const catalog = profileSet === 'tuning' ? TUNING_PROFILES : REPORTING_PROFILES;
  const profiles = Object.values(catalog);
  const results = [];

  for (const profile of profiles) {
    const byPolicy = { adaptive: [], fixed: [] };

    for (const seed of seeds) {
      for (const policy of ['adaptive', 'fixed']) {
        const run = runPolicySimulation({
          profile,
          policy,
          seed,
          sessionsBudget,
          targetWpm,
        });
        const heldOut = evaluateHeldOutAssessment(run.learner, seed, targetWpm);
        byPolicy[policy].push({
          seed,
          heldOut,
          totalTypedChars: run.totalTypedChars,
          masteredKeysCount: run.masteredKeysCount,
          unlockedKeysCount: run.unlockedKeysCount,
          reviewSessionsCount: run.reviewSessionsCount,
          foundationsCompleted: run.courseProgress.foundationsCompleted,
          fluencyCompleted: run.courseProgress.fluencyCompleted,
        });
      }
    }

    const aggregate = (runs) => ({
      totalTypedChars: summarizeSeries(runs.map((r) => r.totalTypedChars)),
      netWpm: summarizeSeries(runs.map((r) => r.heldOut.netWpm)),
      rawAccuracy: summarizeSeries(runs.map((r) => r.heldOut.rawAccuracy)),
      weakKeysRemaining: summarizeSeries(runs.map((r) => r.heldOut.weakKeysRemaining)),
      masteredKeys: summarizeSeries(runs.map((r) => r.masteredKeysCount)),
      unlockedKeys: summarizeSeries(runs.map((r) => r.unlockedKeysCount)),
      foundationsCompleted: summarizeSeries(runs.map((r) => r.foundationsCompleted)),
      fluencyCompleted: summarizeSeries(runs.map((r) => r.fluencyCompleted)),
    });

    const adaptiveSummary = aggregate(byPolicy.adaptive);
    const fixedSummary = aggregate(byPolicy.fixed);

    results.push({
      profileId: profile.id,
      profileLabel: profile.label,
      adaptive: adaptiveSummary,
      fixed: fixedSummary,
      delta: {
        netWpm: adaptiveSummary.netWpm.mean - fixedSummary.netWpm.mean,
        rawAccuracy: adaptiveSummary.rawAccuracy.mean - fixedSummary.rawAccuracy.mean,
        weakKeysRemaining:
          adaptiveSummary.weakKeysRemaining.mean - fixedSummary.weakKeysRemaining.mean,
        masteredKeys: adaptiveSummary.masteredKeys.mean - fixedSummary.masteredKeys.mean,
      },
    });
  }

  return {
    configVersion: SIMULATION_CONFIG_VERSION,
    profileSet,
    seeds: [...seeds],
    sessionsBudget,
    targetWpm,
    heldOutLengthChars: [...HELD_OUT_ASSESSMENT_TEXT].length,
    results,
  };
}

/**
 * Formats a structured evaluation report into concise Markdown tables for CLI output or docs.
 *
 * @param {object} report Output from `runEvaluationSuite`.
 * @returns {string} Markdown summary.
 */
export function formatEvaluationMarkdown(report) {
  const fmt = (stat, digits = 2) =>
    `${stat.mean.toFixed(digits)} ± ${stat.sd.toFixed(digits)}`;
  const fmtCi = (stat, digits = 2) =>
    `${stat.mean.toFixed(digits)} ± ${stat.sd.toFixed(digits)} (95% CI ±${stat.ci95HalfWidth.toFixed(digits)})`;
  const sign = (value, digits = 2) =>
    `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;

  const lines = [
    `Config version: \`${report.configVersion}\` | Profile set: \`${report.profileSet}\` | Budget: \`${report.sessionsBudget}\` sessions | Target: \`${report.targetWpm}\` WPM | Seeds: \`${report.seeds.join(', ')}\``,
    '',
    '| Profile | Policy | Chars Practiced | Held-out Net WPM (mean ± sd, 95% CI) | Held-out Raw Acc % (mean ± sd, 95% CI) | Weak Keys Left | Mastered Keys | Unlocked Keys | Courses (Foundations / Fluency) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const row of report.results) {
    for (const policy of ['adaptive', 'fixed']) {
      const s = row[policy];
      lines.push(
        `| ${row.profileLabel} | ${policy} | ${Math.round(s.totalTypedChars.mean)} | ${fmtCi(s.netWpm)} | ${fmtCi(s.rawAccuracy)} | ${fmt(s.weakKeysRemaining, 1)} | ${fmt(s.masteredKeys, 1)} | ${fmt(s.unlockedKeys, 1)} | ${s.foundationsCompleted.mean.toFixed(1)}/3 · ${s.fluencyCompleted.mean.toFixed(1)}/2 |`,
      );
    }
    lines.push(
      `| *${row.profileLabel} Δ (adaptive − fixed)* | — | 0 | ${sign(row.delta.netWpm)} | ${sign(row.delta.rawAccuracy)} | ${sign(row.delta.weakKeysRemaining, 1)} | ${sign(row.delta.masteredKeys, 1)} | — | — |`,
    );
  }

  return lines.join('\n');
}
