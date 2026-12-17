/**
 * Learning path service: keyboard map, user key progress, and explainable recommendations.
 * Supports skip-placement execution (SYS-16, SYS-60).
 */

import { ensureKeyProgress, skipPlacementService } from '../stats/service.js';
import { isKeyReviewDue, selectDueReviews } from '../adaptive/spacedReview.js';
import { transaction } from '../../db/transaction.js';
import { recommendNext } from './recommend.js';
import { localDate, previousDate } from '../gamification/rules.js';

export function createPathService({ database, now = () => new Date() }) {
  const service = async (user) =>
    transaction(database, async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;

      const groups = await ensureKeyProgress(tx, user.id);
      const current = await tx.user.findUnique({ where: { id: user.id } });
      const instant = now();

      const rawKeys = await tx.keyStat.findMany({
        where: { userId: user.id },
        orderBy: { key: 'asc' },
        select: {
          key: true,
          status: true,
          accuracy: true,
          avgMs: true,
          attempts: true,
          latencySamples: true,
          sessions: true,
          nextReviewAt: true,
        },
      });

      const keys = rawKeys.map((row) => {
        const { nextReviewAt, ...rest } = row;
        return {
          ...rest,
          reviewDue: isKeyReviewDue({ status: rest.status, nextReviewAt }, instant),
        };
      });

      const sessionRows = await tx.typingSession.findMany({
        where: { userId: user.id, status: 'completed' },
        orderBy: { completedAt: 'desc' },
        take: 100,
        select: {
          id: true,
          mode: true,
          netWpm: true,
          grossWpm: true,
          rawAccuracy: true,
          finalAccuracy: true,
          durationMs: true,
          xpEarned: true,
          completedAt: true,
        },
      });
      // Serialize timestamps once so JSON responses and shared DTO validation see ISO strings.
      const sessions = sessionRows.map((session) => ({
        ...session,
        completedAt: session.completedAt?.toISOString() ?? null,
      }));

      const completedSessions = await tx.typingSession.count({
        where: {
          userId: user.id,
          status: 'completed',
          mode: { in: ['lesson', 'practice', 'review'] },
        },
      });

      const dueReviews = selectDueReviews(rawKeys, instant);

      const today = localDate(instant, current.timezone);
      const activity = await tx.dailyActivity.findUnique({
        where: { userId_localDate: { userId: user.id, localDate: today } },
      });
      const minutesToday = (activity?.durationMs ?? 0) / 60000;
      const streak = [today, previousDate(today)].includes(current.lastPracticeDate)
        ? current.streak
        : 0;

      return {
        user: {
          name: current.name,
          email: current.email,
          xp: current.xp,
          level: current.level,
        },
        groups,
        keys,
        sessions,
        recentSessions: sessions.slice(0, 5),
        streak,
        dailyGoal: {
          goalMinutes: current.dailyGoalMinutes,
          minutesToday,
          done: minutesToday >= current.dailyGoalMinutes,
        },
        recommendation: recommendNext({
          placementDone: current.placementDone,
          completedSessions,
          keys,
          targetWpm: current.targetWpm,
          dueReviews,
        }),
      };
    });

  service.skipPlacement = async (userId) =>
    transaction(database, async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      return skipPlacementService(tx, userId);
    });

  return service;
}
