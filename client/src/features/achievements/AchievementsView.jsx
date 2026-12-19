// Achievements & Milestones view: renders real server-owned XP, level,
// daily goal (in minutes), streak (with timezone context), and explicit
// unavailable state when server badge policy is not yet implemented.
import { useMemo, useState } from 'react';
import { useAuth } from '../../hooks/useAuth.js';
import { useTranslation } from '../../i18n/useTranslation.js';
import { Loading } from '../../components/Loading.jsx';
import { ErrorMessage } from '../../components/ErrorMessage.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';
import { CheckIcon, FlameIcon, LockIcon, TrophyIcon } from '../../components/ui/Icons.jsx';
import { formatMetricNumber } from '../../lib/formatMetricNumber.js';
import {
  computeDailyGoalProgress,
  computeLevelProgress,
  useGamification,
} from '../gamification/hooks/useGamification.js';

export function AchievementsView() {
  const { t, locale } = useTranslation();
  const { user } = useAuth();
  const [badgeFilter, setBadgeFilter] = useState('all');
  const gamificationQuery = useGamification(true);
  const { data, isPending, isError, error, isFetching, refetch } =
    gamificationQuery;

  const badgeList = useMemo(() => {
    const badges = data?.badges;
    if (!Array.isArray(badges)) return [];
    const sorted = [...badges].sort((a, b) => Number(b.earned) - Number(a.earned));
    if (badgeFilter === 'earned') return sorted.filter((b) => b.earned);
    if (badgeFilter === 'locked') return sorted.filter((b) => !b.earned);
    return sorted;
  }, [data, badgeFilter]);

  const earnedBadgesCount = useMemo(() => {
    const badges = data?.badges;
    return Array.isArray(badges) ? badges.filter((b) => b.earned).length : 0;
  }, [data]);

  if (isPending) {
    return <Loading labelKey="achievements.loading" />;
  }

  if (isError && !data) {
    return (
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-4 font-display text-3xl font-bold">
          {t('achievements.title')}
        </h1>
        <ErrorMessage
          error={error}
          title={t('achievements.errorTitle')}
          message={t('achievements.errorDescription')}
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      </div>
    );
  }

  const levelProgress = computeLevelProgress(
    data.xp,
    data.level,
    data.xpPerLevel,
  );
  const goalProgress = computeDailyGoalProgress(data.dailyGoal);
  const timezone = data.timezone || user?.timezone || null;
  const hasBadges = Array.isArray(data.badges);
  const minutesTodayLabel = formatMetricNumber(goalProgress.minutesToday) ?? '0';
  const goalMinutesLabel = formatMetricNumber(goalProgress.goalMinutes) ?? '0';
  const remainingMinutesLabel =
    formatMetricNumber(goalProgress.remainingMinutes) ?? '0';

  const formatEarnedDate = (value) => {
    if (!value) return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime())
      ? null
      : new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(parsed);
  };

  return (
    <div className="tf-page-enter mx-auto flex max-w-5xl flex-col gap-7">
      {isError && (
        <div>
          <p role="status" className="mb-2 text-sm text-muted">
            {t('achievements.refreshFailed')}
          </p>
          <ErrorMessage
            error={error}
            onRetry={() => refetch()}
            retrying={isFetching}
          />
        </div>
      )}

      <header className="tf-reveal rounded-[20px] border border-border-subtle bg-[#242E3E] p-6 text-[#F5F3F0] shadow-card sm:p-8">
        <div className="relative z-1">
          <h1 className="mb-1.5 font-display text-[32px] font-bold leading-[44px] text-[#F5F3F0] max-md:text-[24px] max-md:leading-[32px]">
            {t('achievements.title')}
          </h1>
          <p className="text-[#F5F3F0]/85">{t('achievements.description')}</p>
        </div>
      </header>

      {/* Level & XP Progress Card */}
      <section
        aria-labelledby="level-progress-heading"
        className="tf-panel relative overflow-hidden rounded-card border border-border-subtle bg-surface p-6 shadow-card sm:p-7"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-reward-accent via-learning-accent/60 to-transparent"
        />
        <div className="mb-3 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold uppercase tracking-wide text-reward-text">
              {t('achievements.currentRank')}
            </span>
            <h2
              id="level-progress-heading"
              className="font-display text-[28px] font-bold leading-tight max-md:text-2xl"
            >
              {t('achievements.levelLabel', { level: levelProgress.level })}
            </h2>
          </div>
          <div className="text-end">
            <div
              dir="ltr"
              className="text-[28px] font-bold leading-tight [font-variant-numeric:tabular-nums] text-learning-strong max-md:text-2xl"
            >
              {levelProgress.xpIntoLevel} / {levelProgress.xpPerLevel} XP
            </div>
            <div className="text-xs text-muted">
              {t('achievements.totalXp', { xp: levelProgress.xp })}
            </div>
          </div>
        </div>

        <div
          role="progressbar"
          aria-valuenow={levelProgress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t('achievements.levelProgressLabel')}
          className="h-3 overflow-hidden rounded-md bg-subtle"
        >
          <div
            className={`${levelProgress.percent > 0 ? 'tf-progress-shimmer ' : ''}h-full rounded-md bg-reward-accent transition-[width] duration-500 motion-reduce:transition-none`}
            style={{ width: `${levelProgress.percent}%` }}
          />
        </div>

        <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-muted">
          <span>
            {t('achievements.levelLabel', { level: levelProgress.level })}
          </span>
          <span>
            {t('achievements.xpUntilNextLevel', {
              xp: levelProgress.xpToNextLevel,
              nextLevel: levelProgress.nextLevel,
            })}
          </span>
        </div>
        {!data.xpPerLevel && (
          <p className="mt-2 text-xs text-muted">
            {t('achievements.policyXpNote', {
              xpPerLevel: levelProgress.xpPerLevel,
            })}
          </p>
        )}
      </section>

      {/* Daily Goal & Streak Summary */}
      <section
        aria-labelledby="goal-streak-heading"
        className="grid grid-cols-1 gap-5 md:grid-cols-2"
      >
        <div className="tf-panel tf-stat-tile rounded-card border border-border-subtle bg-surface p-6 shadow-card">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2
              id="goal-streak-heading"
              className="font-display text-lg font-bold"
            >
              {t('achievements.dailyGoalTitle')}
            </h2>
            <span
              className={[
                'rounded-full px-3 py-1 text-xs font-bold',
                goalProgress.done
                  ? 'bg-success-soft text-success-text'
                  : 'bg-subtle text-muted',
              ].join(' ')}
            >
              {goalProgress.done
                ? t('achievements.goalDone')
                : t('achievements.goalInProgress')}
            </span>
          </div>

          <div
            dir="ltr"
            className="mb-2 text-2xl font-bold [font-variant-numeric:tabular-nums]"
          >
            {minutesTodayLabel} / {goalMinutesLabel} {t('achievements.minutesUnit')}
          </div>

          <div
            role="progressbar"
            aria-valuenow={goalProgress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t('achievements.dailyGoalTitle')}
            className="h-2.5 overflow-hidden rounded-md bg-subtle"
          >
            <div
              className={`${goalProgress.percent > 0 && !goalProgress.done ? 'tf-progress-shimmer ' : ''}h-full rounded-md bg-success-accent transition-[width] duration-500 motion-reduce:transition-none`}
              style={{ width: `${goalProgress.percent}%` }}
            />
          </div>

          <p className="mt-2 text-sm text-muted">
            {goalProgress.done
              ? t('dashboard.goalComplete')
              : t('dashboard.minutesRemaining', {
                  minutes: remainingMinutesLabel,
                })}
          </p>
          <p className="mt-1 text-xs text-muted">
            {timezone
              ? t('achievements.timezoneLabel', { timezone })
              : t('achievements.timezoneUnavailable')}
          </p>
        </div>

        <div className="tf-panel tf-stat-tile rounded-card border border-border-subtle bg-surface p-6 shadow-card">
          <div className="mb-2 flex items-center gap-2">
            <FlameIcon size={20} className="text-streak-text" />
            <h2 className="font-display text-lg font-bold">
              {t('achievements.streakTitle')}
            </h2>
          </div>

          <div className="text-2xl font-bold [font-variant-numeric:tabular-nums]">
            {t('achievements.streakDays', { count: data.streak })}
          </div>
          <p className="mt-2 text-sm text-muted">
            {data.streak > 0
              ? t('achievements.streakActiveNote')
              : t('achievements.streakZeroNote')}
          </p>
          <p className="mt-1 text-xs text-muted">
            {timezone
              ? t('achievements.timezoneLabel', { timezone })
              : t('achievements.timezoneUnavailable')}
          </p>
        </div>
      </section>

      {/* Badges Section */}
      <section aria-labelledby="badges-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2
              id="badges-heading"
              className="font-display text-xl font-bold"
            >
              {t('achievements.badgesTitle')}
            </h2>
            {hasBadges && data.badges.length > 0 && (
              <span className="rounded-full bg-success-soft px-3 py-1 font-mono text-xs font-bold text-success-text" dir="ltr">
                {t('achievements.earnedCount', {
                  earned: earnedBadgesCount,
                  total: data.badges.length,
                })}
              </span>
            )}
          </div>

          {hasBadges && data.badges.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('achievements.badgesTitle')}>
              {[
                { id: 'all', label: t('achievements.filterAll') },
                { id: 'earned', label: t('achievements.filterEarned') },
                { id: 'locked', label: t('achievements.filterLocked') },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={badgeFilter === tab.id}
                  onClick={() => setBadgeFilter(tab.id)}
                  className={[
                    'tf-pressable min-h-10 rounded-full px-4 py-1.5 text-xs font-bold transition-colors',
                    badgeFilter === tab.id
                      ? 'bg-action-primary text-action-foreground shadow-primary'
                      : 'border border-border-control bg-surface text-muted hover:bg-subtle hover:text-ink',
                  ].join(' ')}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {!hasBadges ? (
          <EmptyState
            title={t('achievements.badgesUnavailableTitle')}
            description={t('achievements.badgesUnavailableDescription')}
          />
        ) : data.badges.length === 0 ? (
          <EmptyState
            title={t('achievements.badgesEmptyTitle')}
            description={t('achievements.badgesEmptyDescription')}
          />
        ) : badgeList.length === 0 ? (
          <EmptyState
            title={t('achievements.badgesTitle')}
            description={t('achievements.noFilteredBadges')}
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {badgeList.map((badge, idx) => {
              const earnedDate = formatEarnedDate(badge.earnedAt);
              return (
                <article
                  key={badge.id}
                  style={{ '--tf-stagger-index': Math.min(idx, 10) }}
                  className={[
                    'tf-stagger-item flex items-start gap-4 rounded-card bg-surface p-5 shadow-card',
                    badge.earned
                      ? 'tf-badge-earned border-2 border-success-accent'
                      : 'border border-border-subtle opacity-80',
                  ].join(' ')}
                >
                  <div
                    className={[
                      'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl',
                      badge.earned
                        ? 'bg-success-soft text-success-text'
                        : 'bg-subtle text-muted',
                    ].join(' ')}
                  >
                    {badge.earned ? (
                      <TrophyIcon size={22} />
                    ) : (
                      <LockIcon size={20} />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="mb-0.5 flex items-center gap-1.5 font-bold">
                      <span>{badge.title}</span>
                      {badge.earned && (
                        <CheckIcon
                          size={16}
                          className="shrink-0 text-success-text"
                        />
                      )}
                    </div>
                    <p className="mb-1.5 text-sm text-muted">
                      {badge.description}
                    </p>
                    {badge.earned ? (
                      <span className="text-xs font-bold text-success-text">
                        {earnedDate
                          ? t('achievements.earnedOn', { date: earnedDate })
                          : t('achievements.earned')}
                      </span>
                    ) : (
                      <span className="text-xs italic text-muted">
                        {badge.criteria
                          ? t('achievements.criteriaLabel', {
                              criteria: badge.criteria,
                            })
                          : t('achievements.unearned')}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
