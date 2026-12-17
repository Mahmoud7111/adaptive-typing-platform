/**
 * Transactional gamification persistence and summary queries (SYS-34, SYS-35, SYS-46, SYS-47).
 * Persists deduplicated XpEvent records, daily activity, streaks, and one-time
 * badges inside the caller's locked user transaction.
 */
import { gamificationResponseSchema } from '@typeflow/shared';
import {
  buildRewardEvents,
  evaluateNewBadges,
  localDate,
  normalizeTimezone,
  previousDate,
  rewards,
  STARTER_BADGE_DEFINITIONS,
} from './rules.js';

/** Ensure starter Badge catalog rows exist before awarding UserBadge records. */
async function ensureBadgeCatalog(tx) {
  for (const item of STARTER_BADGE_DEFINITIONS) {
    await tx.badge.upsert({
      where: { code: item.code },
      update: { name: item.title, description: item.description },
      create: { code: item.code, name: item.title, description: item.description },
    });
  }
}

/**
 * Atomically apply and persist rewards for a completed session inside an active
 * `User ... FOR UPDATE` transaction.
 * @param {object} tx Prisma transaction client.
 * @param {object} params
 * @param {string} params.userId Owner UUID.
 * @param {object} params.session TypingSession record being completed.
 * @param {object} params.score Official replay score.
 * @param {object} params.rules Captured session rules.
 * @param {object} params.modePolicy Mode policy (`earnsRewards`, `updatesLearning`).
 * @param {Date} params.instant Completion timestamp.
 * @returns {Promise<object>} Computed reward totals, events, and newly awarded badges.
 */
export async function applySessionRewards(
  tx,
  { userId, session, score, rules, modePolicy, instant },
) {
  const user = await tx.user.findUnique({ where: { id: userId } });
  const timezone = normalizeTimezone(rules.timezone ?? user.timezone);
  const today = localDate(instant, timezone);

  if (!modePolicy.earnsRewards) {
    return {
      xpEarned: 0,
      xp: user.xp,
      level: user.level,
      leveledUp: false,
      streak: user.streak,
      today,
      timezone,
      rewards: [],
      badgesEarned: [],
    };
  }

  // One exercise reused across courses earns exercise-scoped XP only once per user.
  const exerciseKey = rules.courseContext?.exerciseId ?? rules.exerciseKey ?? null;
  let exerciseAlreadyRewarded = false;
  if (exerciseKey && tx.xpEvent?.findUnique) {
    const existingExerciseReward = await tx.xpEvent.findUnique({
      where: {
        userId_eventKey: {
          userId,
          eventKey: `exercise:${exerciseKey}`,
        },
      },
    });
    exerciseAlreadyRewarded = Boolean(existingExerciseReward);
  }

  // Guard session-level XP uniqueness against duplicate persistence calls.
  const existingSessionReward = tx.xpEvent?.findUnique
    ? await tx.xpEvent.findUnique({
      where: {
        userId_eventKey: {
          userId,
          eventKey: `xp:${session.id}`,
        },
      },
    })
    : null;

  const computed = (exerciseAlreadyRewarded || existingSessionReward)
    ? {
      xpEarned: 0,
      xp: user.xp,
      level: user.level,
      streak: user.streak,
      today,
      timezone,
    }
    : rewards(score, { ...user, timezone }, rules, instant);

  const prevActivity = tx.dailyActivity?.findUnique
    ? await tx.dailyActivity.findUnique({
      where: { userId_localDate: { userId, localDate: today } },
    })
    : null;
  const prevMinutes = (prevActivity?.durationMs ?? 0) / 60_000;
  const updatedDurationMs = (prevActivity?.durationMs ?? 0) + score.metrics.activeDurationMs;
  const updatedMinutes = updatedDurationMs / 60_000;
  const dailyGoalJustCompleted = computed.xpEarned > 0
    && prevMinutes < user.dailyGoalMinutes
    && updatedMinutes >= user.dailyGoalMinutes;

  if (computed.xpEarned > 0) {
    await tx.user.update({
      where: { id: userId },
      data: {
        xp: computed.xp,
        level: computed.level,
        streak: computed.streak,
        lastPracticeDate: today,
      },
    });

    await tx.dailyActivity.upsert({
      where: { userId_localDate: { userId, localDate: today } },
      create: {
        userId,
        localDate: today,
        timezone,
        durationMs: score.metrics.activeDurationMs,
      },
      update: {
        timezone,
        durationMs: { increment: score.metrics.activeDurationMs },
      },
    });
  }

  const [masteredRows, existingBadges, completedSessionsCount] = await Promise.all([
    tx.keyStat?.findMany
      ? tx.keyStat.findMany({
        where: { userId, status: 'mastered' },
        select: { key: true },
      })
      : [],
    tx.userBadge?.findMany
      ? tx.userBadge.findMany({
        where: { userId },
        include: { badge: { select: { code: true } } },
      })
      : [],
    tx.typingSession?.count
      ? tx.typingSession.count({
        where: {
          userId,
          status: 'completed',
          mode: { in: ['lesson', 'practice', 'review'] },
        },
      })
      : 0,
  ]);

  const newBadges = evaluateNewBadges({
    mode: session.mode,
    xpEarned: computed.xpEarned,
    metrics: score.metrics,
    streak: computed.streak,
    masteredKeys: masteredRows.map((row) => row.key),
    existingBadgeCodes: existingBadges.map((row) => row.badge.code),
    completedSessionsCount,
    level: computed.level,
    dailyGoalCompleted: updatedMinutes >= user.dailyGoalMinutes,
  });

  if (newBadges.length > 0 && tx.badge?.upsert && tx.userBadge?.createMany) {
    await ensureBadgeCatalog(tx);
    const badgeRecords = await tx.badge.findMany({
      where: { code: { in: newBadges.map((b) => b.code) } },
    });
    await tx.userBadge.createMany({
      data: badgeRecords.map((badge) => ({
        userId,
        badgeId: badge.id,
        earnedAt: instant,
      })),
      skipDuplicates: true,
    });
  }

  const rewardEvents = buildRewardEvents({
    sessionId: session.id,
    reward: computed,
    prevLevel: user.level,
    prevStreak: user.streak,
    dailyGoalJustCompleted,
    newBadges,
  });

  const ledgerRows = rewardEvents.map((event) => ({
    userId,
    sessionId: session.id,
    eventKey: event.id,
    type: event.type,
    amount: event.amount ?? 0,
    localDate: today,
    timezone,
    metadata: event,
  }));

  if (exerciseKey && computed.xpEarned > 0) {
    ledgerRows.push({
      userId,
      sessionId: session.id,
      eventKey: `exercise:${exerciseKey}`,
      type: 'xp',
      amount: 0,
      localDate: today,
      timezone,
      metadata: { exerciseKey, deduplicationMarker: true },
    });
  }

  if (ledgerRows.length > 0 && tx.xpEvent?.createMany) {
    await tx.xpEvent.createMany({
      data: ledgerRows,
      skipDuplicates: true,
    });
  }

  return {
    xpEarned: computed.xpEarned,
    xp: computed.xp,
    level: computed.level,
    leveledUp: computed.level > user.level,
    streak: computed.streak,
    today,
    timezone,
    rewards: rewardEvents,
    badgesEarned: newBadges.map((b) => b.code),
  };
}

/**
 * Read the signed-in student's current gamification summary, daily goal progress,
 * and earned/locked badge catalog.
 * @param {object} database Prisma client.
 * @param {string} userId Owner UUID.
 * @param {Date} [now] Current timestamp.
 * @returns {Promise<object>} Validated gamificationResponseSchema payload.
 */
export async function getGamificationSummary(database, userId, now = new Date()) {
  const [user, settings, earnedBadges] = await Promise.all([
    database.user.findUnique({ where: { id: userId } }),
    database.settingVersion.findUnique({ where: { id: 'teammate-migration-v1' } }),
    database.userBadge.findMany({
      where: { userId },
      include: { badge: true },
    }),
  ]);

  const timezone = normalizeTimezone(user.timezone);
  const today = localDate(now, timezone);
  const activity = await database.dailyActivity.findUnique({
    where: { userId_localDate: { userId, localDate: today } },
  });

  const minutesToday = (activity?.durationMs ?? 0) / 60_000;
  const streak = [today, previousDate(today)].includes(user.lastPracticeDate)
    ? user.streak
    : 0;
  const xpPerLevel = settings?.values?.xpPerLevel ?? 500;
  const earnedByCode = new Map(
    earnedBadges.map((entry) => [entry.badge.code, entry.earnedAt]),
  );

  const badges = STARTER_BADGE_DEFINITIONS.map((item) => {
    const earnedAt = earnedByCode.get(item.code) ?? null;
    return {
      id: item.code,
      title: item.title,
      description: item.description,
      earned: earnedAt !== null,
      earnedAt: earnedAt ? earnedAt.toISOString() : null,
      criteria: item.criteria,
    };
  });

  return gamificationResponseSchema.parse({
    xp: user.xp,
    level: user.level,
    streak,
    dailyGoal: {
      goalMinutes: user.dailyGoalMinutes,
      minutesToday,
      done: minutesToday >= user.dailyGoalMinutes,
    },
    xpPerLevel,
    timezone,
    badges,
  });
}

/**
 * Idempotently backfill legacy aggregate-only User.xp into the XpEvent ledger
 * without modifying any existing completed TypingSession.result records.
 * @param {object} database Prisma client.
 * @param {Date} [now] Backfill timestamp.
 * @returns {Promise<{backfilledCount: number}>} Count of newly inserted backfill events.
 */
export async function backfillLegacyXpEvents(database, now = new Date()) {
  const users = await database.user.findMany({
    where: {
      xp: { gt: 0 },
      xpEvents: { none: {} },
    },
    select: {
      id: true,
      xp: true,
      timezone: true,
    },
  });

  if (users.length === 0) return { backfilledCount: 0 };

  const result = await database.xpEvent.createMany({
    data: users.map((user) => {
      const timezone = normalizeTimezone(user.timezone);
      return {
        userId: user.id,
        sessionId: null,
        eventKey: `legacy_backfill:${user.id}`,
        type: 'legacy_backfill',
        amount: user.xp,
        localDate: localDate(now, timezone),
        timezone,
        metadata: { source: 'aggregate_user_xp' },
      };
    }),
    skipDuplicates: true,
  });

  return { backfilledCount: result.count };
}
