// Shared RewardsContext and pure event-deduplication helper.
// Kept in a .js module so React Fast Refresh and Node unit tests can both import it.
import { createContext } from 'react';

export const RewardsContext = createContext(null);

/**
 * Normalize one server-issued reward event into the notification shape used by
 * RewardNotifications. Incomplete or unknown events are dropped so malformed
 * payloads never render blank toasts.
 *
 * @param {object} reward Server reward event from a completed session.
 * @returns {object | null} Notification payload or null when unsupported.
 */
function normalizeRewardEvent(reward) {
  if (!reward?.id || typeof reward.type !== 'string') {
    return null;
  }
  if (
    reward.type === 'xp' &&
    Number.isFinite(reward.amount) &&
    reward.amount > 0
  ) {
    return {
      id: reward.id,
      type: 'xp',
      amount: reward.amount,
    };
  }
  if (
    reward.type === 'level' &&
    Number.isFinite(reward.level) &&
    reward.level > 0
  ) {
    return {
      id: reward.id,
      type: 'level',
      level: reward.level,
    };
  }
  if (
    reward.type === 'streak' &&
    Number.isFinite(reward.streak) &&
    reward.streak > 0
  ) {
    return {
      id: reward.id,
      type: 'streak',
      streak: reward.streak,
    };
  }
  if (reward.type === 'goal') {
    return {
      id: reward.id,
      type: 'goal',
    };
  }
  if (
    reward.type === 'badge' &&
    typeof reward.badgeTitle === 'string' &&
    reward.badgeTitle.trim()
  ) {
    return {
      id: reward.id,
      type: 'badge',
      badgeTitle: reward.badgeTitle,
    };
  }
  return null;
}

/**
 * Build deduplicated official reward notification events from a completed
 * server session result. Pure helper for unit testing and context reuse.
 *
 * @param {object} result Official completed session result.
 * @param {object} [options] Notification guards and deduplication state.
 * @param {boolean} [options.recovered] Skip celebrations for recovered saved results.
 * @param {Iterable<object>} [options.newRewards] Server reward events not shown before.
 * @param {Set<string>} [options.seenIds] Mutable set of already-notified event IDs.
 * @param {string} [options.mode] Session mode; placement never celebrates.
 * @returns {Array<object>} New deduplicated notification events.
 */
export function buildSessionRewardEvents(
  result,
  {
    recovered = false,
    newRewards = [],
    seenIds = new Set(),
    mode = 'practice',
  } = {},
) {
  if (!result || recovered || mode === 'placement') {
    return [];
  }

  const events = [];
  const register = (event) => {
    if (!event?.id || seenIds.has(event.id)) {
      return;
    }
    seenIds.add(event.id);
    events.push(event);
  };

  let hasServerLevel = false;
  let hasServerStreak = false;

  for (const reward of newRewards) {
    const event = normalizeRewardEvent(reward);
    if (!event) {
      continue;
    }
    if (event.type === 'level') {
      hasServerLevel = true;
    }
    if (event.type === 'streak') {
      hasServerStreak = true;
    }
    register(event);
  }

  // Older saved results may omit explicit level/streak reward events. Synthesize
  // fallbacks from result totals only when this attempt did not already supply
  // the matching official event.
  if (
    !hasServerLevel &&
    result.leveledUp &&
    Number.isFinite(result.level)
  ) {
    register({
      id: `level:${result.sessionId}:${result.level}`,
      type: 'level',
      level: result.level,
    });
  }

  if (
    !hasServerStreak &&
    result.xpEarned > 0 &&
    Number.isFinite(result.streak) &&
    result.streak > 0
  ) {
    register({
      id: `streak:${result.sessionId}:${result.streak}`,
      type: 'streak',
      streak: result.streak,
    });
  }

  return events;
}
