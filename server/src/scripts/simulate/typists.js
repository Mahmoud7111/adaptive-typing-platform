/**
 * Explicit simulated typist profiles and neutral key-level learning dynamics (BE-23, SRS §15).
 *
 * Scientific & fairness invariants:
 * - Pure, seeded, deterministic: never reads Date.now() or Math.random().
 * - Separate tuning (`TUNING_PROFILES`) and final reporting (`REPORTING_PROFILES`)
 *   profile sets so parameters are never tuned on the reported evaluation profiles.
 * - Neutral learning dynamics: skill improvement per typed keystroke depends ONLY on
 *   which key was practiced and the learner's current latent skill, NEVER on which
 *   policy label (`adaptive` vs `fixed`) selected the passage.
 * - Simulation results show behavior under these stated assumptions, not proof that
 *   humans learn faster (SRS §15).
 */

/** Version identifier for reproducible evaluation runs and reports. */
export const SIMULATION_CONFIG_VERSION = 'be23-sim-v1';

/** All 26 lowercase English letters tracked by the latent typist model. */
export const ALPHABET_KEYS = Object.freeze([...'abcdefghijklmnopqrstuvwxyz']);

/**
 * Deterministic 32-bit PRNG (Mulberry32) yielding floats in [0, 1).
 *
 * @param {number} seed Integer seed.
 * @returns {() => number} Deterministic random generator.
 */
export function createSeededRng(seed) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Draws one standard normal sample using the Box-Muller transform.
 *
 * @param {() => number} rng Seeded PRNG in [0, 1).
 * @returns {number} Approximate N(0, 1) variate.
 */
function sampleStandardNormal(rng) {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Final reporting profiles required by SRS section 15 and BE-23.
 * Never used for parameter tuning.
 */
export const REPORTING_PROFILES = Object.freeze({
  novice: Object.freeze({
    id: 'novice',
    set: 'reporting',
    label: 'Novice typist',
    description: 'Uniformly slow latency and elevated initial error rate across all keys.',
    baseLatencyMs: 520,
    minLatencyMs: 210,
    baseErrorProb: 0.09,
    minErrorProb: 0.012,
    latencyLearnRate: 0.018,
    errorLearnRate: 0.022,
    dailyDecayRate: 0.008,
    correctionProb: 0.35,
    latencyJitterRatio: 0.12,
    weakKeys: [],
    weakKeyLatencyMultiplier: 1,
    weakKeyErrorAdd: 0,
  }),
  'slow-accurate': Object.freeze({
    id: 'slow-accurate',
    set: 'reporting',
    label: 'Slow-accurate typist',
    description: 'High initial accuracy (low error rate) with slow inter-key latency.',
    baseLatencyMs: 490,
    minLatencyMs: 195,
    baseErrorProb: 0.015,
    minErrorProb: 0.006,
    latencyLearnRate: 0.02,
    errorLearnRate: 0.012,
    dailyDecayRate: 0.006,
    correctionProb: 0.5,
    latencyJitterRatio: 0.1,
    weakKeys: ['g', 'h', 'p', 'z'],
    weakKeyLatencyMultiplier: 1.25,
    weakKeyErrorAdd: 0.01,
  }),
  'fast-inaccurate': Object.freeze({
    id: 'fast-inaccurate',
    set: 'reporting',
    label: 'Fast-inaccurate typist',
    description: 'Quick initial keystrokes paired with high error rates that fail the accuracy gate.',
    baseLatencyMs: 245,
    minLatencyMs: 165,
    baseErrorProb: 0.11,
    minErrorProb: 0.014,
    latencyLearnRate: 0.012,
    errorLearnRate: 0.024,
    dailyDecayRate: 0.009,
    correctionProb: 0.4,
    latencyJitterRatio: 0.14,
    weakKeys: ['d', 'f', 'e', 'r', 'c', 'v'],
    weakKeyLatencyMultiplier: 1.05,
    weakKeyErrorAdd: 0.045,
  }),
  'uneven-keys': Object.freeze({
    id: 'uneven-keys',
    set: 'reporting',
    label: 'Uneven-key typist',
    description: 'Proficient on most keys but sharply weak on a specific subset of keys.',
    baseLatencyMs: 265,
    minLatencyMs: 175,
    baseErrorProb: 0.018,
    minErrorProb: 0.008,
    latencyLearnRate: 0.018,
    errorLearnRate: 0.024,
    dailyDecayRate: 0.01,
    correctionProb: 0.45,
    latencyJitterRatio: 0.11,
    weakKeys: ['a', 'k', 'g', 'q', 'p', 'z'],
    weakKeyLatencyMultiplier: 1.85,
    weakKeyErrorAdd: 0.12,
  }),
});

/**
 * Separate tuning-only calibration profiles (disjoint from `REPORTING_PROFILES`).
 */
export const TUNING_PROFILES = Object.freeze({
  'tuning-balanced': Object.freeze({
    id: 'tuning-balanced',
    set: 'tuning',
    label: 'Tuning balanced',
    description: 'Moderate speed and accuracy used only for calibration sanity checks.',
    baseLatencyMs: 360,
    minLatencyMs: 185,
    baseErrorProb: 0.045,
    minErrorProb: 0.01,
    latencyLearnRate: 0.018,
    errorLearnRate: 0.02,
    dailyDecayRate: 0.007,
    correctionProb: 0.4,
    latencyJitterRatio: 0.11,
    weakKeys: ['s', 'l', 't', 'm'],
    weakKeyLatencyMultiplier: 1.4,
    weakKeyErrorAdd: 0.05,
  }),
  'tuning-erratic': Object.freeze({
    id: 'tuning-erratic',
    set: 'tuning',
    label: 'Tuning erratic',
    description: 'High jitter and uneven error spikes for calibration checks.',
    baseLatencyMs: 310,
    minLatencyMs: 175,
    baseErrorProb: 0.075,
    minErrorProb: 0.012,
    latencyLearnRate: 0.015,
    errorLearnRate: 0.022,
    dailyDecayRate: 0.01,
    correctionProb: 0.3,
    latencyJitterRatio: 0.16,
    weakKeys: ['j', 'h', 'y', 'b'],
    weakKeyLatencyMultiplier: 1.5,
    weakKeyErrorAdd: 0.08,
  }),
});

/**
 * Initializes the latent per-key skill state for a simulated typist profile.
 * Both policies start from an identical clone of this state.
 *
 * @param {object} profile Profile definition from `REPORTING_PROFILES` or `TUNING_PROFILES`.
 * @returns {object} Mutable latent learner state `{ profile, skills, totalKeystrokes }`.
 */
export function createLatentLearner(profile) {
  const weakSet = new Set(profile.weakKeys ?? []);
  const skills = {};

  for (const key of ALPHABET_KEYS) {
    const isWeak = weakSet.has(key);
    skills[key] = {
      latencyMs: profile.baseLatencyMs * (isWeak ? profile.weakKeyLatencyMultiplier : 1),
      errorProb: Math.min(0.45, profile.baseErrorProb + (isWeak ? profile.weakKeyErrorAdd : 0)),
      practicedCount: 0,
    };
  }

  return {
    profile,
    skills,
    totalKeystrokes: 0,
  };
}

/**
 * Applies mild, policy-neutral forgetting over elapsed simulated days to unpracticed keys.
 *
 * @param {object} learner Latent learner state.
 * @param {number} [daysElapsed=1] Number of days since previous session.
 */
export function applyNeutralDecay(learner, daysElapsed = 1) {
  const { profile, skills } = learner;
  const decay = Math.min(0.15, (profile.dailyDecayRate ?? 0.008) * Math.max(0, daysElapsed));
  if (decay <= 0) {
    return;
  }

  const weakSet = new Set(profile.weakKeys ?? []);
  for (const key of ALPHABET_KEYS) {
    const skill = skills[key];
    const ceilingLatency =
      profile.baseLatencyMs * (weakSet.has(key) ? profile.weakKeyLatencyMultiplier : 1);
    const ceilingError = Math.min(
      0.45,
      profile.baseErrorProb + (weakSet.has(key) ? profile.weakKeyErrorAdd : 0),
    );
    skill.latencyMs += (ceilingLatency - skill.latencyMs) * decay;
    skill.errorProb += (ceilingError - skill.errorProb) * decay;
  }
}

/**
 * Generates canonical typing events for a passage from a latent learner state
 * and updates latent key skills neutrally per practiced keystroke (when `learn` is true).
 *
 * @param {string} text Assigned English passage.
 * @param {object} learner Latent learner state.
 * @param {() => number} rng Seeded PRNG.
 * @param {object} [options={}] Simulation options.
 * @param {number} [options.difficulty=1] Passage difficulty level (1–3).
 * @param {boolean} [options.learn=true] False during held-out assessment so evaluation does not mutate skill.
 * @returns {{ events: Array<object>, finishTimeMs: number }} Canonical submission payload.
 */
export function simulateTypingEvents(
  text,
  learner,
  rng,
  { difficulty = 1, learn = true } = {},
) {
  const { profile, skills } = learner;
  const events = [];
  let seq = 0;
  let elapsedMs = 0;

  // Mild cognitive load for higher difficulty levels applies equally under every policy.
  const difficultyLatencyFactor = 1 + (Math.max(1, difficulty) - 1) * 0.04;
  const difficultyErrorFactor = 1 + (Math.max(1, difficulty) - 1) * 0.05;

  const chars = [...text];
  for (let index = 0; index < chars.length; index += 1) {
    const expected = chars[index];
    const keySkill = skills[expected] ?? {
      latencyMs: profile.baseLatencyMs * 0.75,
      errorProb: profile.baseErrorProb * 0.5,
      practicedCount: 0,
    };

    const drawStepMs = () => {
      const jitter = 1 + sampleStandardNormal(rng) * (profile.latencyJitterRatio ?? 0.12);
      const rawMs = keySkill.latencyMs * difficultyLatencyFactor * Math.max(0.55, Math.min(1.65, jitter));
      return Math.max(60, Math.round(rawMs));
    };

    if (seq > 0) {
      elapsedMs += drawStepMs();
    }

    const effectiveErrorProb = Math.min(0.45, keySkill.errorProb * difficultyErrorFactor);
    const madeMistake = expected !== ' ' && rng() < effectiveErrorProb;

    if (madeMistake) {
      const wrongChar = expected === 'z' ? 'x' : 'z';
      events.push({ seq, type: 'insert', t: elapsedMs, char: wrongChar });
      seq += 1;

      if (rng() < (profile.correctionProb ?? 0.4)) {
        elapsedMs += Math.max(70, Math.round(drawStepMs() * 0.85));
        events.push({ seq, type: 'backspace', t: elapsedMs });
        seq += 1;

        elapsedMs += Math.max(70, Math.round(drawStepMs() * 0.9));
        events.push({ seq, type: 'insert', t: elapsedMs, char: expected });
        seq += 1;
      }
    } else {
      events.push({ seq, type: 'insert', t: elapsedMs, char: expected });
      seq += 1;
    }

    // Neutral per-keystroke learning update (identical for adaptive and fixed policies).
    if (learn && skills[expected]) {
      const skill = skills[expected];
      skill.latencyMs =
        profile.minLatencyMs +
        (skill.latencyMs - profile.minLatencyMs) * (1 - profile.latencyLearnRate);
      skill.errorProb =
        profile.minErrorProb +
        (skill.errorProb - profile.minErrorProb) * (1 - profile.errorLearnRate);
      skill.practicedCount += 1;
      learner.totalKeystrokes += 1;
    }
  }

  return {
    events,
    finishTimeMs: elapsedMs,
  };
}
