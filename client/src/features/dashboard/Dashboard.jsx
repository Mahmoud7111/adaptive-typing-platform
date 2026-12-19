/**
 * Student dashboard view: implements the Figma "04 Dashboard" (node 4:5) and
 * "10 Mobile dashboard" (node 4:11) layout — dark-navy learning recommendation
 * with sculpted F/J artwork, compact learning-path preview rows, open-divider
 * practice journal, and 280px supporting rail (daily goal, apricot streak & XP,
 * and review/progress card) — backed strictly by real server responses.
 */
import { Loading } from '../../components/Loading.jsx';
import { ErrorMessage } from '../../components/ErrorMessage.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';
import { useTranslation } from '../../i18n/useTranslation.js';
import {
  PlayIcon,
  FlameIcon,
  TrendingUpIcon,
  BookOpenIcon,
  RotateCcwIcon,
} from '../../components/ui/Icons.jsx';
import { useDashboard } from './hooks/useDashboard.js';
import { formatMetricNumber } from '../../lib/formatMetricNumber.js';

/** Display current request state without replacing the dashboard's data ownership. */
function RequestState({ error, onRetry, loading = false, retrying = false }) {
  if (loading) {
    return <Loading compact />;
  }
  return error ? (
    <ErrorMessage error={error} onRetry={onRetry} retrying={retrying} />
  ) : null;
}

/** Format an ISO session timestamp for the active locale without throwing on invalid dates. */
function formatSessionDate(value, locale) {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

/** Localize activity labels only; the server owns the actual adaptive reason. */
function getRecommendationCopy(recommendation, t) {
  const titles = {
    placement: 'dashboard.placementTitle',
    timed: 'dashboard.timedTitle',
    practice: 'dashboard.nextPractice',
  };
  return {
    title: t(titles[recommendation.activity]),
    reason: recommendation.reason,
  };
}

/**
 * Render the authenticated learner dashboard.
 *
 * @param {object} props Component properties.
 * @param {() => void} props.onStartPractice Launch adaptive practice callback.
 * @param {() => void} [props.onResumeSession] Resume active session callback.
 * @param {(destination: string) => void} props.onNavigate Shell navigation callback.
 * @param {boolean} [props.launchPending=false] Whether a session start request is in flight.
 * @param {boolean} [props.hasActiveSession=false] Whether an unsubmitted session is active.
 * @returns {import('react').ReactElement} Dashboard layout.
 */
export function Dashboard({
  onStartPractice,
  onResumeSession,
  onNavigate,
  launchPending = false,
  hasActiveSession = false,
}) {
  const { isRTL, locale, t } = useTranslation();
  const dashboardQuery = useDashboard();

  if (dashboardQuery.isPending) {
    return <Loading labelKey="dashboard.loading" />;
  }
  if (dashboardQuery.isError && !dashboardQuery.data) {
    return (
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-4 font-display text-3xl font-bold">
          {t('dashboard.title')}
        </h1>
        <RequestState
          error={dashboardQuery.error}
          onRetry={() => dashboardQuery.refetch()}
          retrying={dashboardQuery.isFetching}
        />
      </div>
    );
  }

  const data = dashboardQuery.data;
  const user = data.user;
  const dailyGoal = data.dailyGoal;
  const goal = dailyGoal.goalMinutes;
  const minutes = dailyGoal.minutesToday;
  const goalPercent =
    goal > 0 ? Math.min(100, Math.round((minutes / goal) * 100)) : 0;
  const recentSessions = data.recentSessions;
  const recommendation = data.recommendation;
  const recommendationCopy = getRecommendationCopy(recommendation, t);
  const focusKeyChar = (recommendation?.weakestKey || 'f').toLowerCase();
  const secondaryPairChar = focusKeyChar === 'f' ? 'j' : 'f';

  return (
    <div className="tf-page-enter grid grid-cols-[minmax(0,_1fr)_280px] items-start gap-6 max-xl:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-6">
        {dashboardQuery.isError && (
          <div>
            <p role="status" className="mb-2 text-muted">
              {t('dashboard.refreshFailed')}
            </p>
            <RequestState
              error={dashboardQuery.error}
              onRetry={() => dashboardQuery.refetch()}
              retrying={dashboardQuery.isFetching}
            />
          </div>
        )}

        <header>
          <h1 className="mb-1.5 font-display text-[32px] font-bold leading-[44px] max-md:text-[24px] max-md:leading-[32px]">
            {t('dashboard.welcome', {
              suffix: user.name ? `${isRTL ? '، ' : ', '}${user.name}` : '',
            })}
          </h1>
          <p className="text-muted">{t('dashboard.syncedActivity')}</p>
        </header>

        {/* Outer section retains semantic bg-surface while presenting the Figma 4:5 navy recommendation canvas */}
        <section
          className="overflow-hidden rounded-[4px] border border-border-subtle bg-surface shadow-card"
          aria-labelledby="recommendation-title"
        >
          <div className="relative overflow-hidden bg-[#242E3E] p-5 text-[#F5F3F0] sm:p-8">
            <div className="mb-3 flex items-center gap-2.5 font-mono text-base font-medium text-[#F5F3F0] sm:text-xl">
              <img
                src="/brand/figma/c82f25d5855a6c5e.svg"
                alt=""
                width="18"
                height="14"
                aria-hidden="true"
                className="shrink-0"
              />
              <span>{t('dashboard.serverRecommendation')}</span>
            </div>

            <h2
              id="recommendation-title"
              className="mb-2 font-display text-xl font-bold text-[#F5F3F0] sm:text-2xl"
            >
              {recommendationCopy.title}
            </h2>

            <p
              className="mb-5 max-w-2xl text-base leading-relaxed text-[#F5F3F0]/90"
              lang="en"
              dir="ltr"
            >
              {recommendationCopy.reason}
            </p>

            {recommendation.activity !== 'practice' &&
              recommendation.activity !== 'placement' && (
                <p className="mb-4 text-sm text-[#F5F3F0]/85">
                  {t('dashboard.modeUnavailable')}
                </p>
              )}

            <div className="mb-6 flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2" dir="ltr" lang="en">
                {recommendation?.weakestKey && (
                  <span className="sr-only">{t('dashboard.focusKey')}</span>
                )}
                <kbd className="inline-flex size-12 items-center justify-center rounded-control border-2 border-learning-lip bg-[#EAE8E4] font-display text-xl font-bold text-[#242E3E] shadow-node">
                  {focusKeyChar}
                </kbd>
                <kbd className="inline-flex size-12 items-center justify-center rounded-control border-2 border-learning-lip bg-[#EAE8E4] font-display text-xl font-bold text-[#242E3E] shadow-node">
                  {secondaryPairChar}
                </kbd>
              </div>

              <div
                className="hidden font-mono text-2xl tracking-wide text-[#F5F3F0] sm:block"
                dir="ltr"
                lang="en"
                aria-hidden="true"
              >
                <span className="border-b-2 border-learning-accent pb-0.5">
                  {focusKeyChar}
                </span>
                {` ${secondaryPairChar}   ${focusKeyChar} ${secondaryPairChar}`}
              </div>
            </div>

            <div className="relative z-10 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={
                  hasActiveSession && onResumeSession
                    ? onResumeSession
                    : recommendation.activity === 'placement'
                      ? () => onNavigate('placement')
                      : onStartPractice
                }
                disabled={launchPending}
                aria-busy={launchPending}
                className="tf-btn-shine tf-pressable inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-control bg-action-primary px-6 font-bold text-action-foreground transition hover:bg-action-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <PlayIcon size={17} />
                <span>
                  {t(
                    launchPending
                      ? 'common.loading'
                      : hasActiveSession
                        ? 'sessionFlow.returnToSession'
                        : recommendation.activity === 'placement'
                          ? 'placement.startPlacement'
                          : recommendation.activity !== 'practice'
                            ? 'dashboard.practiceAlternative'
                            : 'dashboard.startPractice',
                  )}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('courses')}
                className="tf-pressable inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-control border border-border-control bg-surface px-5 text-sm font-bold text-ink transition-colors hover:border-learning-accent hover:bg-subtle"
              >
                <BookOpenIcon size={16} />
                <span>{t('nav.courses')}</span>
              </button>
            </div>

            <img
              src="/brand/figma/38fef11695fbd525.svg"
              alt=""
              width="250"
              height="138"
              decoding="async"
              aria-hidden="true"
              className="pointer-events-none absolute end-4 bottom-2 hidden w-[210px] opacity-95 md:block lg:w-[250px]"
            />
          </div>
        </section>

        {/* Compact Learning Path Preview matching Figma 04 Dashboard (node 7:100) */}
        <section
          aria-labelledby="dashboard-path-preview-title"
          className="flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-3">
            <h2
              id="dashboard-path-preview-title"
              className="font-display text-xl font-bold text-ink"
            >
              {t('dashboard.learningPath')}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('learningPath')}
              className="min-h-11 text-sm font-bold text-action-link underline underline-offset-4 cursor-pointer"
            >
              {t('nav.learningPath')} {isRTL ? '←' : '→'}
            </button>
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-4 rounded-[8px] bg-suggested-drill px-3 py-2.5">
              <span
                className="inline-flex size-12 shrink-0 items-center justify-center rounded-control border border-border-control bg-success-soft font-display text-lg font-bold text-success-text"
                dir="ltr"
                lang="en"
              >
                a s
              </span>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-base font-bold text-ink">
                  {t('landing.sampleLesson1Title')}
                </p>
                <p className="m-0 text-sm text-muted">
                  {t('landing.sampleLesson1State')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] bg-selected-key-evidence px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-4">
                <span
                  className="inline-flex size-12 shrink-0 items-center justify-center rounded-control border-2 border-learning-lip bg-learning-accent font-display text-lg font-bold text-learning-foreground shadow-node"
                  dir="ltr"
                  lang="en"
                >
                  {`${focusKeyChar} ${secondaryPairChar}`}
                </span>
                <div className="min-w-0">
                  <p className="m-0 text-base font-bold text-ink">
                    {recommendationCopy.title}
                  </p>
                  <p className="m-0 text-sm text-muted">
                    {t('landing.sampleLesson3State')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('learningPath')}
                className="min-h-11 px-2 text-sm font-bold text-action-link underline underline-offset-4 cursor-pointer"
              >
                {t('landing.exploreCourseBtn')} {isRTL ? '←' : '→'}
              </button>
            </div>

            <div className="flex items-center gap-4 rounded-[8px] bg-subtle px-3 py-2.5">
              <span
                className="inline-flex size-12 shrink-0 items-center justify-center rounded-control border border-border-control bg-disabled-bg font-display text-lg font-bold text-ink"
                dir="ltr"
                lang="en"
              >
                g h
              </span>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-base font-bold text-ink">
                  {t('landing.sampleLesson4Title')}
                </p>
                <p className="m-0 text-sm text-muted">
                  {t('landing.sampleLesson4State')}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Open-divider Practice Journal matching Figma 04 Dashboard (node 7:120) */}
        <section
          className="flex flex-col gap-3"
          aria-labelledby="recent-sessions-title"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img
                src="/brand/figma/bfe4fa56ad48700d.svg"
                alt=""
                width="16"
                height="16"
                aria-hidden="true"
                className="shrink-0 opacity-80"
              />
              <h2
                id="recent-sessions-title"
                className="font-display text-xl font-bold text-ink"
              >
                {t('dashboard.recentSessions')}
              </h2>
            </div>
            {recentSessions.length > 0 && (
              <span className="rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-xs font-bold tabular-nums text-muted">
                {recentSessions.length}
              </span>
            )}
          </div>

          {recentSessions.length === 0 ? (
            <div className="rounded-card border border-border-subtle bg-surface">
              <EmptyState description={t('dashboard.emptySessions')} />
            </div>
          ) : (
            <div
              className="overflow-x-auto rounded-card border border-border-subtle bg-surface px-4 py-2 focus-visible:outline-2 focus-visible:outline-focus-ring sm:px-5"
              tabIndex={0}
              role="region"
              aria-labelledby="recent-sessions-title"
            >
              <table
                className={`w-full min-w-[500px] border-collapse ${
                  isRTL ? 'text-right' : 'text-left'
                }`}
              >
                <thead>
                  <tr className="border-b border-border-subtle text-sm font-bold text-ink">
                    <th className="py-3 pe-4">{t('dashboard.activity')}</th>
                    <th className="px-3 py-3">{t('dashboard.netSpeed')}</th>
                    <th className="px-3 py-3">{t('dashboard.rawAccuracy')}</th>
                    <th className="py-3 ps-3">{t('dashboard.completed')}</th>
                  </tr>
                </thead>
                <tbody>
                  {recentSessions.map((session) => (
                    <tr
                      key={session.id}
                      className="border-b border-border-subtle text-base transition-colors last:border-0"
                    >
                      <td className="py-3.5 pe-4 font-normal text-ink">
                        {t('dashboard.practiceLabel')}
                      </td>
                      <td
                        className="px-3 py-3.5 font-mono font-bold text-ink"
                        dir="ltr"
                      >
                        {session.netWpm == null
                          ? t('dashboard.unavailable')
                          : `${formatMetricNumber(session.netWpm)} WPM`}
                      </td>
                      <td
                        className="px-3 py-3.5 font-mono text-ink"
                        dir="ltr"
                      >
                        {session.rawAccuracy == null
                          ? t('dashboard.unavailable')
                          : `${formatMetricNumber(session.rawAccuracy)}%`}
                      </td>
                      <td className="py-3.5 ps-3 text-sm text-muted">
                        {formatSessionDate(session.completedAt, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Supporting 280px learning rail matching Figma 04 Dashboard (node 7:86) */}
      <aside className="flex min-w-0 flex-col gap-5">
        <section
          className="rounded-card border border-border-subtle bg-surface p-5 sm:p-6"
          aria-labelledby="daily-goal-title"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 id="daily-goal-title" className="text-xl font-bold text-ink">
              {t('dashboard.dailyGoal')}
            </h2>
            <span
              className="rounded-full bg-subtle px-2.5 py-0.5 text-xs font-bold tabular-nums text-muted"
              dir="ltr"
            >
              {minutes.toFixed(1)} / {goal} min
            </span>
          </div>
          <div
            className="h-2.5 overflow-hidden rounded-full bg-subtle"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax={goal || 1}
            aria-valuenow={Math.min(minutes, goal)}
            aria-label={t('dashboard.dailyGoal')}
          >
            <div
              className={`${
                goalPercent > 0 && !dailyGoal.done ? 'tf-progress-shimmer ' : ''
              }h-full rounded-full bg-success-accent transition-[width] duration-500 motion-reduce:transition-none`}
              style={{ width: `${goalPercent}%` }}
            />
          </div>
          <p className="mt-3 mb-4 text-sm leading-relaxed text-muted">
            {dailyGoal.done
              ? t('dashboard.goalComplete')
              : goal > 0
                ? t('dashboard.minutesRemaining', {
                    minutes: Math.max(0, goal - minutes).toFixed(1),
                  })
                : t('dashboard.setGoal')}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="tf-pressable flex min-h-12 w-full cursor-pointer items-center justify-center rounded-control border border-border-control bg-surface px-4 text-sm font-bold text-ink hover:border-learning-accent hover:bg-subtle"
          >
            {t('nav.profile')}
          </button>
        </section>

        {/* Apricot Learning Rhythm / Streak & XP panel (Figma node 7:141) */}
        <section
          className="rounded-card border border-warning-accent/20 bg-streak-panel p-5 sm:p-6"
          aria-labelledby="account-level-title"
        >
          <div className="mb-2.5 flex items-center gap-2.5 text-streak-text">
            <FlameIcon size={20} />
            <h2 id="account-level-title" className="text-base font-bold text-ink">
              {t('dashboard.dayStreak', { days: data.streak })}
            </h2>
          </div>
          <p className="mb-3.5 text-sm leading-relaxed text-muted">
            {t('dashboard.accountProgress')}
          </p>
          <div className="mb-3.5 h-px bg-border-subtle" />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold text-ink">
            <span>
              {t('dashboard.level')} {user.level}
            </span>
            <span className="font-mono font-bold text-ink">{user.xp} XP</span>
          </div>
        </section>

        {/* Mint Review & Progress panel (Figma node 7:149) */}
        <section
          className="rounded-card border border-success-accent/25 bg-success-soft p-5 sm:p-6"
          aria-labelledby="dashboard-review-rail-title"
        >
          <div className="mb-2 flex items-center gap-2 text-learning-strong">
            <RotateCcwIcon size={17} />
            <h2 id="dashboard-review-rail-title" className="text-lg font-bold">
              {t('nav.review')}
            </h2>
          </div>
          <p className="mb-4 text-sm leading-relaxed text-learning-strong">
            {t('landing.review')}
          </p>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('review')}
              className="tf-pressable flex min-h-12 w-full cursor-pointer items-center justify-center rounded-control border border-border-control bg-surface px-4 text-sm font-bold text-ink hover:border-learning-accent hover:bg-subtle"
            >
              {t('nav.review')}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('progress')}
              className="tf-pressable flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-control border border-border-control bg-surface px-4 text-sm font-bold text-ink hover:border-learning-accent hover:bg-subtle"
            >
              <TrendingUpIcon size={16} />
              <span>{t('dashboard.viewProgress')}</span>
            </button>
          </div>
        </section>
      </aside>
    </div>
  );
}
