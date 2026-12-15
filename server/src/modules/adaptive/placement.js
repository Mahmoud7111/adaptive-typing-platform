/**
 * Pure placement evaluation and compatible reassessment engine.
 * Implements SRS Section 9.2, Section 9.6, and SYS-16, SYS-60, SYS-61:
 * - Broad diagnostic coverage across all 26 English letters.
 * - Group skip rule: each prerequisite letter requires at least 3 attempts,
 *   0 errors, and at least 2 eligible latency samples within 1.2 * target latency.
 * - Unlocks groups strictly in prerequisite order.
 * - Skipped groups are marked in_progress, NEVER mastered (no mastery from placement).
 * - No XP or badges from placement alone (SRS 8.3).
 * - Reassessment preserves established learning and earned mastery against sparse/contradictory samples.
 * - Enforces rate-limited reattempt cooldown policy.
 */

import {
  DEFAULT_TARGET_WPM,
  DEFAULT_LATENCY_MULTIPLIER,
  DEFAULT_ENGINE_VERSION,
  calculateTargetLatencyMs,
} from './defaults.js';

/** Minimum accuracy attempts per prerequisite letter required for placement group skip (SRS 9.2). */
export const PLACEMENT_MIN_LETTER_ATTEMPTS = 3;

/** Maximum errors allowed per prerequisite letter for placement group skip (SRS 9.2: 0 errors). */
export const PLACEMENT_MAX_LETTER_ERRORS = 0;

/** Minimum eligible latency samples per prerequisite letter required for placement group skip (SRS 9.2). */
export const PLACEMENT_MIN_LATENCY_SAMPLES = 2;

/** Default cooldown period between reassessment attempts in milliseconds (24 hours). */
export const DEFAULT_PLACEMENT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/**
 * Standard broad diagnostic placement passage covering all 26 letters of the English alphabet (a-z).
 * Broad placement is an explicit assessment alphabet exception (SYS-16, SYS-60).
 */
export const BROAD_PLACEMENT_PASSAGE =
  'the quick brown fox jumps over the lazy dog and packs five dozen liquor jugs with vibrant zeal';

/**
 * Returns a broad diagnostic text for first-entry placement.
 *
 * @returns {string} Assigned placement text containing all 26 lowercase letters.
 */
export function getPlacementPassage() {
  return BROAD_PLACEMENT_PASSAGE;
}

/**
 * Evaluates whether a prerequisite letter meets SRS 9.2 skipping criteria.
 * Criteria: >= 3 attempts, 0 errors, >= 2 latency samples, latency <= 1.2 * target latency.
 *
 * @param {Object} sample Key sample data from placement session replay.
 * @param {number} maxAllowedLatency Latency threshold in milliseconds.
 * @returns {boolean} True if prerequisite letter criteria are fully satisfied.
 */
function letterQualifiesForSkip(sample, maxAllowedLatency) {
  if (!sample) return false;

  const attempts = sample.attempts ?? 0;
  const errors = sample.errors ?? 0;
  const timed = sample.timed ?? sample.latencySamples ?? 0;
  const avgMs =
    timed > 0 && sample.totalMs !== undefined
      ? sample.totalMs / timed
      : (sample.avgMs ?? null);

  const hasEnoughAttempts = attempts >= PLACEMENT_MIN_LETTER_ATTEMPTS;
  const hasNoErrors = errors <= PLACEMENT_MAX_LETTER_ERRORS;
  const hasEnoughLatencySamples = timed >= PLACEMENT_MIN_LATENCY_SAMPLES;
  const isFastEnough = avgMs !== null && avgMs <= maxAllowedLatency;

  return hasEnoughAttempts && hasNoErrors && hasEnoughLatencySamples && isFastEnough;
}

/**
 * Evaluates placement diagnostic evidence against curriculum key groups.
 * Pure function: deterministic given inputs.
 *
 * @param {Object} params Input parameters.
 * @param {Record<string, Object>} params.keySamples Replayed key sample data.
 * @param {Array<Object>} params.groups Curriculum key groups ordered by prerequisite.
 * @param {Array<Object>} [params.currentStats=[]] Existing key stats for returning learners.
 * @param {number} [params.targetWpm=40] Target words per minute.
 * @param {Object} [params.rules={}] Configuration overrides.
 * @returns {Object} Structured placement decision and unlocked groups.
 */
export function evaluatePlacementEvidence({
  keySamples = {},
  groups = [],
  currentStats = [],
  targetWpm = DEFAULT_TARGET_WPM,
  rules = {},
}) {
  const engineVersion = rules.engineVersion ?? DEFAULT_ENGINE_VERSION;
  const latencyMultiplier = rules.latencyMultiplier ?? DEFAULT_LATENCY_MULTIPLIER;
  const targetLatency = calculateTargetLatencyMs(targetWpm);
  const maxAllowedLatency = latencyMultiplier * targetLatency;

  // Track already mastered/unlocked keys from prior learning (SYS-60, SYS-61: preserve established learning)
  const establishedMastered = new Set(
    currentStats.filter((k) => k.status === 'mastered').map((k) => k.key),
  );
  const establishedInProgress = new Set(
    currentStats.filter((k) => k.status === 'in_progress').map((k) => k.key),
  );

  // Group status map: groupId -> qualifiesForSkip (boolean)
  const groupSkipQualified = new Map();
  const unlockedGroupIds = new Set();
  const unlockedKeys = new Set();
  const exemptions = [];

  // Sort groups in prerequisite order (DAG order)
  const sortedGroups = [...groups].sort((a, b) => a.id - b.id);

  for (const group of sortedGroups) {
    const isStarter = group.prerequisiteId === null || group.prerequisiteId === undefined;

    if (isStarter) {
      // Starter groups are always unlocked and active at beginner level
      unlockedGroupIds.add(group.id);
      for (const char of group.keys) {
        unlockedKeys.add(char);
      }

      // Check if starter group's letters qualify to skip successor groups
      const allStarterLettersPass = [...group.keys].every((char) =>
        letterQualifiesForSkip(keySamples[char], maxAllowedLatency),
      );
      groupSkipQualified.set(group.id, allStarterLettersPass);
      continue;
    }

    // Successor group: prerequisite must qualify for skip (SRS 9.2: unlock only in prerequisite order)
    const prereqQualified = groupSkipQualified.get(group.prerequisiteId) === true;

    if (prereqQualified) {
      // Group qualifies for skip/unlock!
      unlockedGroupIds.add(group.id);
      for (const char of group.keys) {
        unlockedKeys.add(char);
      }

      exemptions.push({
        groupId: group.id,
        groupName: group.name,
        prerequisiteId: group.prerequisiteId,
        reason: `Exempt based on placement diagnostic: prerequisite group ${group.prerequisiteId} verified competence.`,
      });

      // Check if this group's own letters also qualify to unlock subsequent groups
      const thisGroupPasses = [...group.keys].every((char) =>
        letterQualifiesForSkip(keySamples[char], maxAllowedLatency),
      );
      groupSkipQualified.set(group.id, thisGroupPasses);
    } else {
      // Prerequisite failed or was not satisfied: halt further skipping in this prerequisite chain
      groupSkipQualified.set(group.id, false);
    }
  }

  // Preserve established unlocks and mastery (SYS-60, SYS-61)
  for (const char of establishedMastered) {
    unlockedKeys.add(char);
  }
  for (const char of establishedInProgress) {
    unlockedKeys.add(char);
  }

  // Determine starting level recommendation
  let startingLevel = 'beginner';
  let reasonCode = 'BEGINNER_PLACED';
  let reason = 'Placed at initial home row group.';

  if (exemptions.length >= 3) {
    startingLevel = 'advanced';
    reasonCode = 'ADVANCED_PLACED';
    reason = `Diagnostic confirmed advanced competence across ${exemptions.length} key groups.`;
  } else if (exemptions.length >= 1) {
    startingLevel = 'intermediate';
    reasonCode = 'INTERMEDIATE_PLACED';
    reason = `Diagnostic confirmed competence on ${exemptions.length} prerequisite key group(s).`;
  }

  return {
    status: 'completed',
    decision: exemptions.length > 0 ? 'exemptions_granted' : 'beginner_placed',
    startingLevel,
    eligibleGroupIds: Array.from(unlockedGroupIds),
    unlockedKeys: Array.from(unlockedKeys),
    exemptions,
    reasonCode,
    reason,
    provenance: {
      engineVersion,
      targetWpm,
      targetLatencyMs: targetLatency,
      maxAllowedLatency,
    },
  };
}

/**
 * Produces a beginner starting placement when the learner opts to skip placement (SYS-16).
 * No fabricated evidence is recorded.
 *
 * @param {Object} params Input parameters.
 * @param {Array<Object>} params.groups Curriculum key groups.
 * @returns {Object} Skipped placement decision placing learner at home row.
 */
export function skipPlacement({ groups = [] }) {
  const starterGroups = groups.filter(
    (g) => g.prerequisiteId === null || g.prerequisiteId === undefined,
  );
  const starterGroupIds = starterGroups.map((g) => g.id);
  const starterKeys = starterGroups.flatMap((g) => [...g.keys]);

  return {
    status: 'skipped',
    decision: 'skipped',
    startingLevel: 'beginner',
    eligibleGroupIds: starterGroupIds,
    unlockedKeys: starterKeys,
    exemptions: [],
    reasonCode: 'PLACEMENT_SKIPPED',
    reason: 'Skipped placement diagnostic; placed at initial home row group.',
    provenance: {
      engineVersion: DEFAULT_ENGINE_VERSION,
    },
  };
}

/**
 * Checks whether a student is eligible for reassessment under the rate-limiting reattempt policy.
 *
 * @param {Object} params Input parameters.
 * @param {Date|string|null} params.lastPlacementAt Timestamp of last completed placement.
 * @param {Date} [params.now=new Date()] Current reference time.
 * @param {number} [params.cooldownMs=86400000] Required cooldown duration in milliseconds (default 24h).
 * @returns {{ allowed: boolean, remainingMs: number, nextAllowedAt: Date|null, reasonCode?: string, reason?: string }}
 */
export function checkReassessmentEligibility({
  lastPlacementAt = null,
  now = new Date(),
  cooldownMs = DEFAULT_PLACEMENT_COOLDOWN_MS,
}) {
  if (!lastPlacementAt) {
    return {
      allowed: true,
      remainingMs: 0,
      nextAllowedAt: null,
    };
  }

  const lastTime = new Date(lastPlacementAt).getTime();
  const currentTime = now.getTime();
  const elapsed = currentTime - lastTime;

  if (elapsed < cooldownMs) {
    const remainingMs = cooldownMs - elapsed;
    const nextAllowedAt = new Date(lastTime + cooldownMs);
    const remainingHours = Math.ceil(remainingMs / (60 * 60 * 1000));

    return {
      allowed: false,
      remainingMs,
      nextAllowedAt,
      reasonCode: 'PLACEMENT_COOLDOWN_ACTIVE',
      reason: `Reassessment is rate-limited. Next attempt available in approximately ${remainingHours} hour(s).`,
    };
  }

  return {
    allowed: true,
    remainingMs: 0,
    nextAllowedAt: null,
  };
}
