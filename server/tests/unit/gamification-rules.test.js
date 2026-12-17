/**
 * Unit tests for BE-18 pure captured-policy gamification rules:
 * XP/levels, timezone day assignment, streaks, one-time badges, and reward events.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRewardEvents,
  evaluateNewBadges,
  localDate,
  nextStreak,
  normalizeTimezone,
  rewards,
} from '../../src/modules/gamification/rules.js';

test('normalizeTimezone and localDate handle valid IANA zones, day boundaries, and invalid fallback', () => {
  assert.equal(normalizeTimezone('Africa/Cairo'), 'Africa/Cairo');
  assert.equal(normalizeTimezone('Invalid/Zone'), 'UTC');

  // 2026-12-10T23:30:00Z is Dec 10 in New York (-05:00) and Dec 11 in Tokyo (+09:00)
  const instant = new Date('2026-12-10T23:30:00.000Z');
  assert.equal(localDate(instant, 'America/New_York'), '2026-12-10');
  assert.equal(localDate(instant, 'Asia/Tokyo'), '2026-12-11');
});

test('rewards and nextStreak respect minimumRewardMs, xpPerLevel, and streak continuity', () => {
  const rules = { minimumRewardMs: 1000, xpPerLevel: 500, timezone: 'UTC' };
  const user = { xp: 450, level: 1, streak: 2, lastPracticeDate: '2026-12-09', timezone: 'UTC' };
  const now = new Date('2026-12-10T12:00:00.000Z');

  // Below minimumRewardMs -> 0 XP, streak unchanged
  const tooShort = rewards(
    { finalCorrect: 50, metrics: { activeDurationMs: 500, rawAccuracy: 100 } },
    user,
    rules,
    now,
  );
  assert.equal(tooShort.xpEarned, 0);
  assert.equal(tooShort.xp, 450);
  assert.equal(tooShort.streak, 2);

  // Qualifying session -> earns XP, levels up, advances streak to 3
  const earned = rewards(
    { finalCorrect: 60, metrics: { activeDurationMs: 5000, rawAccuracy: 95 } },
    user,
    rules,
    now,
  );
  assert.equal(earned.xpEarned, 57);
  assert.equal(earned.xp, 507);
  assert.equal(earned.level, 2);
  assert.equal(earned.streak, 3);
  assert.equal(earned.today, '2026-12-10');

  // Same-day repeat keeps streak; gap resets streak to 1
  assert.equal(nextStreak({ lastPracticeDate: '2026-12-10', streak: 3 }, '2026-12-10'), 3);
  assert.equal(nextStreak({ lastPracticeDate: '2026-12-08', streak: 5 }, '2026-12-10'), 1);
});

test('evaluateNewBadges enforces one-time criteria and placement exclusion', () => {
  assert.deepEqual(
    evaluateNewBadges({
      mode: 'placement',
      xpEarned: 100,
      metrics: { rawAccuracy: 100, netWpm: 60 },
      streak: 5,
      masteredKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'],
      existingBadgeCodes: [],
    }),
    [],
  );

  const newlyEarned = evaluateNewBadges({
    mode: 'practice',
    xpEarned: 60,
    metrics: { rawAccuracy: 96, netWpm: 45 },
    streak: 3,
    masteredKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'],
    existingBadgeCodes: ['first_session'],
  });
  assert.deepEqual(
    newlyEarned.map((b) => b.code),
    ['accuracy_95', 'speed_40_wpm', 'streak_3_days', 'home_row_master'],
  );

  const milestoneBadges = evaluateNewBadges({
    mode: 'practice',
    xpEarned: 120,
    metrics: { rawAccuracy: 100, netWpm: 105 },
    streak: 30,
    masteredKeys: [...'abcdefghijklmnopqrstuvwxyz;'],
    existingBadgeCodes: ['first_session', 'accuracy_95', 'speed_40_wpm', 'streak_3_days', 'home_row_master'],
    completedSessionsCount: 50,
    level: 5,
    dailyGoalCompleted: true,
  });
  assert.ok(milestoneBadges.some((b) => b.code === 'sessions_50'));
  assert.ok(milestoneBadges.some((b) => b.code === 'accuracy_100'));
  assert.ok(milestoneBadges.some((b) => b.code === 'speed_100_wpm'));
  assert.ok(milestoneBadges.some((b) => b.code === 'streak_30_days'));
  assert.ok(milestoneBadges.some((b) => b.code === 'daily_goal_done'));
  assert.ok(milestoneBadges.some((b) => b.code === 'full_alphabet_master'));
  assert.ok(milestoneBadges.some((b) => b.code === 'level_5'));
});

test('buildRewardEvents emits validated deduplicatable events', () => {
  const events = buildRewardEvents({
    sessionId: 'sess-1',
    reward: { xpEarned: 80, level: 2, streak: 3, today: '2026-12-10' },
    prevLevel: 1,
    prevStreak: 2,
    dailyGoalJustCompleted: true,
    newBadges: [{ code: 'first_session', title: 'First Steps' }],
  });

  assert.deepEqual(events, [
    { id: 'xp:sess-1', type: 'xp', amount: 80 },
    { id: 'level:sess-1:2', type: 'level', level: 2 },
    { id: 'streak:sess-1:2026-12-10', type: 'streak', streak: 3 },
    { id: 'goal:sess-1:2026-12-10', type: 'goal' },
    { id: 'badge:sess-1:first_session', type: 'badge', badgeTitle: 'First Steps' },
  ]);
});
