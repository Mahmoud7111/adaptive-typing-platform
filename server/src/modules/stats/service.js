/**
 * Stats service: transactional progress tracking for keys and letter pairs.
 * Reads and writes evidence records within an established database transaction.
 * Supports placement group unlocks and skip-to-beginner baseline setup (SYS-16, SYS-60).
 */

import { updateKeyEvidence, eligibleUnlocks } from '../adaptive/mastery.js';
import { updatePairEvidence } from '../adaptive/statsUpdate.js';
import { skipPlacement } from '../adaptive/placement.js';
import {
  applyReviewOutcome,
  scheduleInitialReview,
} from '../adaptive/spacedReview.js';

/**
 * Initializes unlocked (in_progress) key rows for all active curriculum groups if missing,
 * and promotes any legacy locked key rows to in_progress so every key is unlocked for all
 * users while unpracticed letters naturally start with no evidence data yet.
 *
 * @param {Object} tx Prisma transaction client.
 * @param {string} userId UUID of student user.
 * @returns {Promise<Array<Object>>} Active key groups list.
 */
export async function ensureKeyProgress(tx, userId) {
  const groups = await tx.keyGroup.findMany({
    where: { isActive: true },
    orderBy: { id: 'asc' },
  });

  const records = groups.flatMap((group) =>
    [...group.keys].map((key) => ({
      userId,
      key,
      status: 'in_progress',
    })),
  );

  await tx.keyStat.createMany({
    data: records,
    skipDuplicates: true,
  });

  if (typeof tx.keyStat.updateMany === 'function') {
    await tx.keyStat.updateMany({
      where: { userId, status: 'locked' },
      data: { status: 'in_progress' },
    });
  }

  return groups;
}

/**
 * Updates per-key evidence records from replayed session samples and unlocks eligible groups.
 *
 * @param {Object} tx Prisma transaction client.
 * @param {string} userId UUID of student user.
 * @param {Record<string, Object>} keyStats Key sample data from replay.
 * @param {Object} rules Captured session rules, target speed, and accuracy gate outcome.
 * @param {Date} now Current timestamp.
 * @returns {Promise<{ mastered: Array<string>, unlocked: Array<string> }>}
 */
export async function updateKeyProgress(tx, userId, keyStats, rules, now) {
  const mastered = [];
  const unlocked = [];

  for (const [key, sample] of Object.entries(keyStats)) {
    const row = await tx.keyStat.findUnique({
      where: { userId_key: { userId, key } },
    });

    if (!row || row.status === 'locked') {
      continue;
    }

    const updated = updateKeyEvidence(row, sample, rules);
    const data = {
      attempts: updated.attempts,
      latencySamples: updated.latencySamples,
      sessions: updated.sessions,
      accuracy: updated.accuracy,
      avgMs: updated.avgMs,
      status: updated.status,
      updatedAt: now,
    };

    if (row.status !== 'mastered' && data.status === 'mastered') {
      mastered.push(key);
      const initialReview = scheduleInitialReview(now, rules);
      data.reviewStage = initialReview.reviewStage;
      data.lastReviewAt = initialReview.lastReviewAt;
      data.nextReviewAt = initialReview.nextReviewAt;
    }

    await tx.keyStat.update({
      where: { userId_key: { userId, key } },
      data,
    });
  }

  const groups = await tx.keyGroup.findMany({
    where: { isActive: true },
    orderBy: { id: 'asc' },
  });
  const stats = await tx.keyStat.findMany({
    where: { userId },
  });

  if (rules.passed) {
    for (const key of eligibleUnlocks(groups, stats)) {
      const result = await tx.keyStat.updateMany({
        where: { userId, key, status: 'locked' },
        data: { status: 'in_progress' },
      });
      if (result.count) {
        unlocked.push(key);
      }
    }
  }

  return { mastered, unlocked };
}

/**
 * Applies spaced-review assessment outcomes to the user's shared KeyStat rows
 * inside an active transaction (SYS-21, SYS-61).
 *
 * - Insufficient coverage leaves the key's review stage and due date untouched.
 * - Passed review advances the interval stage (1 -> 3 -> 7 -> 14 -> 30 -> 30 days).
 * - Failed review returns the key to `in_progress` and clears `nextReviewAt`
 *   without ever relocking any previously unlocked key group.
 *
 * @param {Object} tx Prisma transaction client.
 * @param {string} userId UUID of the student user.
 * @param {Object} assessment Review session assessment from `assessReviewSession`.
 * @param {Date} now Explicit effective completion timestamp.
 * @param {Object} [config={}] Optional policy overrides captured at session start.
 * @returns {Promise<Array<Object>>} Applied per-key outcome transitions.
 */
export async function applyReviewOutcomes(tx, userId, assessment, now, config = {}) {
  const transitions = [];
  const results = Array.isArray(assessment?.results) ? assessment.results : [];

  for (const result of results) {
    if (!result.assessable) {
      transitions.push({ key: result.key, changed: false, outcome: 'insufficient_evidence' });
      continue;
    }

    const current = await tx.keyStat.findUnique({
      where: { userId_key: { userId, key: result.key } },
      select: {
        status: true,
        reviewStage: true,
        lastReviewAt: true,
        nextReviewAt: true,
      },
    });

    const transition = applyReviewOutcome(current, result, now, config);
    transitions.push({ key: result.key, ...transition });

    if (!transition.changed) {
      continue;
    }

    await tx.keyStat.update({
      where: { userId_key: { userId, key: result.key } },
      data: {
        status: transition.next.status,
        reviewStage: transition.next.reviewStage,
        lastReviewAt: transition.next.lastReviewAt,
        nextReviewAt: transition.next.nextReviewAt,
        updatedAt: now,
      },
    });
  }

  return transitions;
}

/**
 * Unlocks key groups determined by diagnostic placement evaluation.
 * Promotes locked keys to in_progress without demoting already mastered or in_progress keys.
 *
 * @param {Object} tx Prisma transaction client.
 * @param {string} userId UUID of student user.
 * @param {Array<number>} eligibleGroupIds Array of group IDs to unlock.
 * @returns {Promise<Array<string>>} Character keys newly unlocked to in_progress.
 */
export async function applyPlacementUnlocks(tx, userId, eligibleGroupIds = []) {
  if (!eligibleGroupIds.length) {
    return [];
  }

  const groups = await tx.keyGroup.findMany({
    where: {
      isActive: true,
      id: { in: eligibleGroupIds },
    },
  });

  const targetKeys = groups.flatMap((group) => [...group.keys]);
  const unlocked = [];

  for (const key of targetKeys) {
    const res = await tx.keyStat.updateMany({
      where: { userId, key, status: 'locked' },
      data: { status: 'in_progress' },
    });
    if (res.count > 0) {
      unlocked.push(key);
    }
  }

  return unlocked;
}

/**
 * Executes a skip-placement action for the user (SYS-16, SYS-60).
 * Unlocks the beginner home-row groups and marks placementDone = true without fabricated evidence.
 *
 * @param {Object} tx Prisma transaction client.
 * @param {string} userId UUID of student user.
 * @returns {Promise<Object>} Placement decision object.
 */
export async function skipPlacementService(tx, userId) {
  const groups = await ensureKeyProgress(tx, userId);
  const skipResult = skipPlacement({ groups });
  const unlocked = await applyPlacementUnlocks(tx, userId, skipResult.eligibleGroupIds);

  await tx.user.update({
    where: { id: userId },
    data: { placementDone: true },
  });

  return {
    ...skipResult,
    unlockedKeys: unlocked,
  };
}

/**
 * Updates tracked letter-pair evidence records if PairStat is supported by Prisma client.
 * Gracefully no-ops when PairStat table is pending migration (BE-02 schema note).
 *
 * @param {Object} tx Prisma transaction client.
 * @param {string} userId UUID of student user.
 * @param {Record<string, Object>} pairStats Pair sample data from replay.
 * @param {Object} rules Captured session rules.
 * @param {Date} now Current timestamp.
 * @returns {Promise<void>}
 */
export async function updatePairProgress(tx, userId, pairStats, rules, now) {
  if (!tx.pairStat || !pairStats || typeof pairStats !== 'object') {
    return;
  }

  for (const [pair, sample] of Object.entries(pairStats)) {
    const row = await tx.pairStat.findUnique({
      where: { userId_pair: { userId, pair } },
    });

    if (!row) {
      const initial = updatePairEvidence(
        {
          userId,
          pair,
          accuracy: null,
          avgMs: null,
          attempts: 0,
          latencySamples: 0,
          sessions: 0,
        },
        sample,
        rules,
      );
      await tx.pairStat.create({
        data: { ...initial, userId, pair, updatedAt: now },
      });
    } else {
      const updated = updatePairEvidence(row, sample, rules);
      await tx.pairStat.update({
        where: { userId_pair: { userId, pair } },
        data: { ...updated, updatedAt: now },
      });
    }
  }
}

/**
 * Retrieves all key statistics for a user.
 *
 * @param {Object} tx Prisma client or transaction client.
 * @param {string} userId UUID of student user.
 * @returns {Promise<Array<Object>>}
 */
export async function getUserKeyStats(tx, userId) {
  return tx.keyStat.findMany({
    where: { userId },
    orderBy: { key: 'asc' },
  });
}

/**
 * Retrieves tracked letter-pair statistics for a user if available.
 *
 * @param {Object} tx Prisma client or transaction client.
 * @param {string} userId UUID of student user.
 * @returns {Promise<Array<Object>>}
 */
export async function getUserPairStats(tx, userId) {
  if (!tx.pairStat) {
    return [];
  }
  return tx.pairStat.findMany({
    where: { userId },
    orderBy: { pair: 'asc' },
  });
}
