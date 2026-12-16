/**
 * Pure versioned gamification and reward calculations (SYS-34, SYS-35, SYS-46, SYS-47).
 * Uses explicit captured policy rules, validated IANA timezones, and deterministic
 * one-time badge criteria without side effects or database access.
 */
import { rewardNotificationEventSchema } from '@typeflow/shared';

const HOME_ROW_KEYS = ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'];

export const STARTER_BADGE_DEFINITIONS = Object.freeze([
  {
    code: 'first_session',
    title: 'First Steps',
    description: 'Completed your first qualifying typing session.',
    criteria: 'Complete a qualifying non-placement session.',
  },
  {
    code: 'accuracy_95',
    title: 'Precision Typist',
    description: 'Reached 95% or higher raw accuracy.',
    criteria: 'Achieve >= 95% raw accuracy in a qualifying session.',
  },
  {
    code: 'speed_40_wpm',
    title: 'Steady Pace',
    description: 'Reached 40+ net WPM.',
    criteria: 'Achieve >= 40 net WPM in a qualifying session.',
  },
  {
    code: 'streak_3_days',
    title: 'Consistent Habit',
    description: 'Practiced for 3 consecutive days.',
    criteria: 'Maintain a 3-day practice streak.',
  },
  {
    code: 'home_row_master',
    title: 'Home Row Master',
    description: 'Mastered all home-row keys.',
    criteria: 'Master all home-row keys (a, s, d, f, j, k, l, ;).',
  },
]);

/**
 * Validate an IANA timezone string, defaulting safely to 'UTC' if invalid.
 * @param {string|null|undefined} timezone Candidate IANA timezone.
 * @returns {string} Validated timezone identifier.
 */
export function normalizeTimezone(timezone) {
  if (typeof timezone !== 'string' || timezone.trim().length === 0) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
    return timezone;
  } catch {
    return 'UTC';
  }
}

/**
 * Format a Date as YYYY-MM-DD in the learner's validated local timezone.
 * @param {Date} date Instant to format.
 * @param {string} timezone Validated IANA timezone.
 * @returns {string} Local calendar date (YYYY-MM-DD).
 */
export function localDate(date, timezone) {
  const safeZone = normalizeTimezone(timezone);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en', {
      timeZone: safeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * Return the calendar day immediately preceding YYYY-MM-DD.
 * @param {string} day Calendar date string (YYYY-MM-DD).
 * @returns {string} Previous calendar day (YYYY-MM-DD).
 */
export function previousDate(day) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/**
 * Compute updated streak count for a qualifying practice day.
 * @param {{lastPracticeDate?: string|null, streak: number}} user Current user streak state.
 * @param {string} today Learner's local date (YYYY-MM-DD).
 * @returns {number} Updated streak count.
 */
export function nextStreak(user, today) {
  if (user.lastPracticeDate === today) return user.streak;
  return user.lastPracticeDate === previousDate(today) ? user.streak + 1 : 1;
}

/**
 * Compute XP, level, and streak using captured policy rules.
 * @param {object} score Replayed session score.
 * @param {object} user User aggregate state (`xp`, `level`, `streak`, `lastPracticeDate`, `timezone`).
 * @param {object} rules Captured session rules (`minimumRewardMs`, `xpPerLevel`).
 * @param {Date} now Completion timestamp.
 * @returns {{xpEarned: number, xp: number, level: number, streak: number, today: string, timezone: string}}
 */
export function rewards(score, user, rules, now) {
  const timezone = normalizeTimezone(rules?.timezone ?? user?.timezone);
  const xpEarned = score.metrics.activeDurationMs >= rules.minimumRewardMs
    ? Math.floor((score.finalCorrect * score.metrics.rawAccuracy) / 100)
    : 0;
  const xp = user.xp + xpEarned;
  const today = localDate(now, timezone);
  return {
    xpEarned,
    xp,
    level: Math.floor(xp / rules.xpPerLevel) + 1,
    streak: xpEarned ? nextStreak(user, today) : user.streak,
    today,
    timezone,
  };
}

/**
 * Evaluate which starter badges are newly earned from a session outcome.
 * Placement never awards badges, and already-owned badges are never duplicated.
 * @param {object} params
 * @param {string} params.mode Session mode.
 * @param {number} params.xpEarned XP earned in this session.
 * @param {object} params.metrics Scored session metrics.
 * @param {number} params.streak Updated streak count.
 * @param {Iterable<string>} [params.masteredKeys] Currently mastered keys for this user.
 * @param {Iterable<string>} [params.existingBadgeCodes] Already-owned badge codes.
 * @returns {Array<object>} Newly earned badge definitions.
 */
export function evaluateNewBadges({
  mode,
  xpEarned,
  metrics,
  streak,
  masteredKeys = [],
  existingBadgeCodes = [],
}) {
  if (mode === 'placement' || xpEarned <= 0) return [];

  const owned = new Set(existingBadgeCodes);
  const mastered = new Set(masteredKeys);
  const earned = [];

  for (const badge of STARTER_BADGE_DEFINITIONS) {
    if (owned.has(badge.code)) continue;

    let qualifies = false;
    if (badge.code === 'first_session') {
      qualifies = xpEarned > 0;
    } else if (badge.code === 'accuracy_95') {
      qualifies = (metrics?.rawAccuracy ?? 0) >= 95;
    } else if (badge.code === 'speed_40_wpm') {
      qualifies = (metrics?.netWpm ?? 0) >= 40;
    } else if (badge.code === 'streak_3_days') {
      qualifies = streak >= 3;
    } else if (badge.code === 'home_row_master') {
      qualifies = HOME_ROW_KEYS.every((key) => mastered.has(key));
    }

    if (qualifies) {
      earned.push(badge);
    }
  }

  return earned;
}

/**
 * Build validated, deduplicatable reward notification events for session completion.
 * @param {object} params
 * @param {string} params.sessionId Completed session UUID.
 * @param {object} params.reward Computed reward totals.
 * @param {number} params.prevLevel User level before this session.
 * @param {number} params.prevStreak User streak before this session.
 * @param {boolean} [params.dailyGoalJustCompleted] Whether this session crossed the daily goal.
 * @param {Array<object>} [params.newBadges] Newly awarded badge definitions.
 * @returns {Array<object>} Validated rewardNotificationEventSchema entries.
 */
export function buildRewardEvents({
  sessionId,
  reward,
  prevLevel,
  prevStreak,
  dailyGoalJustCompleted = false,
  newBadges = [],
}) {
  const events = [];

  if (reward.xpEarned > 0) {
    events.push({
      id: `xp:${sessionId}`,
      type: 'xp',
      amount: reward.xpEarned,
    });
  }
  if (reward.level > prevLevel) {
    events.push({
      id: `level:${sessionId}:${reward.level}`,
      type: 'level',
      level: reward.level,
    });
  }
  if (reward.xpEarned > 0 && reward.streak > prevStreak) {
    events.push({
      id: `streak:${sessionId}:${reward.today}`,
      type: 'streak',
      streak: reward.streak,
    });
  }
  if (dailyGoalJustCompleted) {
    events.push({
      id: `goal:${sessionId}:${reward.today}`,
      type: 'goal',
    });
  }
  for (const badge of newBadges) {
    events.push({
      id: `badge:${sessionId}:${badge.code}`,
      type: 'badge',
      badgeTitle: badge.title,
    });
  }

  return events.map((event) => rewardNotificationEventSchema.parse(event));
}
