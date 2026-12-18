// Render saved server results or explicitly labelled fixtures; never calculate rewards here.
import { useEffect, useState } from 'react';
import { useTranslation } from '../../i18n/useTranslation.js';
import { formatMetricNumber } from '../../lib/formatMetricNumber.js';
import {
  TrophyIcon,
  FlameIcon,
  ArrowRightIcon,
  CheckIcon,
  RotateCcwIcon,
} from '../../components/ui/Icons.jsx';

/**
 * Smoothly counts up a numeric metric from 0 to its authoritative value over
 * ~480ms. Preserves null/undefined values as unavailable and snaps immediately
 * when prefers-reduced-motion: reduce is active.
 */
function useAnimatedMetric(target) {
  const numeric = typeof target === 'number' && Number.isFinite(target) ? target : null;
  const [animated, setAnimated] = useState({ target: numeric, value: numeric });

  useEffect(() => {
    if (numeric === null) {
      return undefined;
    }
    const prefersReduced = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    )?.matches;
    if (prefersReduced || typeof window.requestAnimationFrame !== 'function') {
      return undefined;
    }

    let rafId = null;
    const durationMs = 480;
    const startTime = performance.now();

    const step = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      setAnimated({
        target: numeric,
        value: progress < 1 ? numeric * eased : numeric,
      });
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [numeric]);

  if (numeric === null) {
    return null;
  }
  return animated.target === numeric ? animated.value : numeric;
}

export function OfficialResult({
  result,
  xpEarned,
  streakDays,
  reason,
  assignedText = '',
  typedText = '',
  isOfficial = true,
  isGuest = false,
  showRewards = true,
  busy = false,
  onContinue,
  onRetry,
  onNextLesson,
  onGuestRegister,
  onNextPassage,
  onViewProgress,
}) {
  const { t, isRTL } = useTranslation();
  const expectedCharacters = Array.from(assignedText);
  const typedCharacters = Array.from(typedText);
  const courseEffect = result?.courseEffect ?? null;
  const isCourseLesson = Boolean(courseEffect);
  const canGoToNextLesson = Boolean(
    courseEffect?.lessonCompleted &&
      !courseEffect?.courseCompleted &&
      courseEffect?.nextLessonId &&
      courseEffect?.enrollmentId &&
      onNextLesson,
  );

  const animatedWpm = useAnimatedMetric(result.netWpm);
  const animatedRawAccuracy = useAnimatedMetric(result.rawAccuracy);
  const animatedFinalAccuracy = useAnimatedMetric(result.finalAccuracy);

  /** Format a display value/unit without turning absent evidence into zero. */
  function formatMetric(value, suffix = '') {
    const formatted = formatMetricNumber(value);
    if (formatted === null) {
      return t('dashboard.unavailable');
    }
    return `${formatted}${suffix}`;
  }

  return (
    <div className="tf-page-enter max-w-210 my-0 mx-auto py-8 px-4">
      {/* Heading */}
      <div className="text-center mb-8">
        <div className="tf-celebration-wrap mb-3">
          {[
            { angle: '0deg', color: 'var(--tf-color-learning-accent)' },
            { angle: '45deg', color: 'var(--tf-color-illustration-tangerine)' },
            { angle: '90deg', color: 'var(--tf-color-success-accent)' },
            { angle: '135deg', color: 'var(--tf-color-warning-accent)' },
            { angle: '180deg', color: 'var(--tf-color-learning-accent)' },
            { angle: '225deg', color: 'var(--tf-color-illustration-tangerine)' },
            { angle: '270deg', color: 'var(--tf-color-success-accent)' },
            { angle: '315deg', color: 'var(--tf-color-warning-accent)' },
          ].map((sparkle) => (
            <span
              key={sparkle.angle}
              aria-hidden="true"
              className="tf-sparkle"
              style={{
                '--tf-angle': sparkle.angle,
                '--tf-sparkle-color': sparkle.color,
              }}
            />
          ))}
          <div className="tf-pop-in relative inline-flex items-center gap-2 py-1.5 px-3.5 rounded-full bg-success-soft text-success-text text-[14px] font-bold">
            <CheckIcon size={16} />
            <span>
              {isGuest
                ? t('guest.resultBadge')
                : isOfficial
                  ? t('results.officialResult')
                  : t('results.developmentSampleLabel')}
            </span>
          </div>
        </div>
        <h1 className="font-display rtl:font-arabic text-[32px] leading-[44px] font-bold max-md:text-[24px] max-md:leading-[32px]">
          {t('results.completedTitle')}
        </h1>
        <p className="text-[16px] leading-[26px] font-normal text-muted mt-1.5">
          {isGuest
            ? t('guest.resultDescription')
            : isOfficial
              ? t('results.officialDescription')
              : t('results.developmentSampleDescription')}
        </p>
      </div>

      {/* 3 Distinct Metrics Row: WPM, Raw Accuracy, Final Accuracy */}
      <div className="mb-8 grid grid-cols-1 overflow-hidden rounded-card border border-border-subtle bg-surface shadow-card sm:grid-cols-3">
        {/* WPM */}
        <div
          className="tf-stagger-item border-b border-t-4 border-b-border-subtle border-t-learning-accent p-5 text-center sm:border-e sm:border-b-0 sm:p-6"
          style={{ '--tf-stagger-index': 0 }}
        >
          <div className="mb-1.5 text-[13px] font-bold uppercase tracking-wider text-muted">
            {t('typing.wpm')}
          </div>
          <div className="font-mono text-[36px] leading-[44px] font-extrabold [font-variant-numeric:tabular-nums] text-learning-strong">
            {formatMetric(animatedWpm)}
          </div>
        </div>

        {/* Raw Accuracy */}
        <div
          className="tf-stagger-item border-b border-t-4 border-b-border-subtle border-t-chart-accuracy p-5 text-center sm:border-e sm:border-b-0 sm:p-6"
          style={{ '--tf-stagger-index': 1 }}
        >
          <div className="mb-1.5 text-[13px] font-bold uppercase tracking-wider text-muted">
            {t('typing.rawAccuracy')}
          </div>
          <div
            className={[
              'font-mono text-[36px] leading-[44px] font-extrabold [font-variant-numeric:tabular-nums]',
              result.rawAccuracy == null ? 'text-muted' : 'text-learning-strong',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {formatMetric(animatedRawAccuracy, '%')}
          </div>
        </div>

        {/* Final Accuracy */}
        <div
          className="tf-stagger-item border-t-4 border-t-success-accent p-5 text-center sm:p-6"
          style={{ '--tf-stagger-index': 2 }}
        >
          <div className="mb-1.5 text-[13px] font-bold uppercase tracking-wider text-muted">
            {t('typing.finalAccuracy')}
          </div>
          <div className="font-mono text-[36px] leading-[44px] font-extrabold [font-variant-numeric:tabular-nums] text-ink">
            {formatMetric(animatedFinalAccuracy, '%')}
          </div>
        </div>
      </div>

      {(expectedCharacters.length > 0 || typedCharacters.length > 0) && (
        <section
          className="mb-7 rounded-card border border-border-subtle bg-surface p-5 sm:p-6"
          aria-labelledby="session-evidence-title"
        >
          <h2
            id="session-evidence-title"
            className="mb-3 font-display text-xl font-bold"
          >
            {t('results.sessionEvidence')}
          </h2>
          <p className="mb-4 text-sm text-muted">
            {t('results.sessionEvidenceHelp')}
          </p>
          <p
            className="wrap-anywhere rounded-control bg-page p-4 font-mono text-lg leading-9 [font-variant-ligatures:none]"
            lang="en"
            dir="ltr"
            aria-label={t('results.sessionEvidence')}
          >
            {expectedCharacters.map((expected, index) => {
              const entered = typedCharacters[index];
              if (entered === undefined) {
                return (
                  <span key={index} className="text-muted">
                    {expected === ' ' ? ' ' : expected}
                  </span>
                );
              }
              const isMistake = entered !== expected;
              return (
                <span
                  key={index}
                  className={isMistake
                    ? 'rounded-sm bg-error-soft text-error-text underline decoration-double decoration-2 underline-offset-4'
                    : 'text-ink'}
                  aria-label={isMistake
                    ? t('results.typedInsteadOf', {
                        typed:
                          entered === ' ' ? t('typing.spaceKey') : entered,
                        expected:
                          expected === ' ' ? t('typing.spaceKey') : expected,
                      })
                    : undefined}
                >
                  {entered === ' ' && isMistake ? '␣' : entered}
                </span>
              );
            })}
          </p>
        </section>
      )}

      {/* Confirmed rewards and the evidence-based next step follow the session evidence. */}
      {isOfficial && (
        <div className="mb-8 flex flex-col gap-5">
          {/* Rewards Earned Card */}
          {( (showRewards && (Number.isFinite(xpEarned) || Number.isFinite(streakDays))) ||
            reason) && (
            <div className="rounded-card border border-border-subtle bg-surface p-5 sm:p-6">
              {showRewards && (Number.isFinite(xpEarned) ||
                Number.isFinite(streakDays)) && (
                <>
                  <div className="flex items-center gap-2 mb-3 text-reward-text">
                    <TrophyIcon size={20} />
                    <span className="font-bold text-[15px]">
                      {t('results.rewardsEarned')}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 items-center">
                    {Number.isFinite(xpEarned) && (
                      <div className="flex items-center gap-2 py-2 px-3.5 rounded-full bg-reward-soft text-reward-text font-bold text-[15px]">
                        <span aria-hidden="true">⭐</span>
                        <span>{t('results.xpEarned', { count: xpEarned })}</span>
                      </div>
                    )}
                    {Number.isFinite(streakDays) && (
                      <div className="flex items-center gap-2 py-2 px-3.5 rounded-full bg-streak-panel text-streak-text font-bold text-[15px]">
                        <FlameIcon size={18} />
                        <span>
                          {t('results.streakMaintained', { days: streakDays })}
                        </span>
                      </div>
                    )}
                  </div>
                </>
              )}
              {reason && (
                <div className="mt-4 rounded-control bg-subtle p-4">
                  <div className="mb-2 font-bold text-[15px]">
                    {t('results.whyPractice')}
                  </div>
                  <p className="text-[14px] leading-[22px] text-muted">
                    {reason}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap justify-center gap-3">
        {isCourseLesson ? (
          <>
            {canGoToNextLesson ? (
              <button
                type="button"
                onClick={() =>
                  onNextLesson({
                    enrollmentId: courseEffect.enrollmentId,
                    lessonId: courseEffect.nextLessonId,
                  })
                }
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 font-body rtl:font-arabic text-[16px] font-bold text-action-foreground bg-action-primary border-0 rounded-full cursor-pointer no-underline shadow-primary [transition:background-color_var(--motion-fast),_box-shadow_var(--motion-fast)] enabled:hover:bg-action-hover enabled:active:bg-action-pressed enabled:active:shadow-none disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed disabled:shadow-none h-12 py-0 px-8"
              >
                <span>{t('sessionFlow.nextLesson')}</span>
                <ArrowRightIcon
                  size={18}
                  className={[isRTL ? 'rotate-180' : 'transform-none']
                    .filter(Boolean)
                    .join(' ')}
                />
              </button>
            ) : !courseEffect.lessonCompleted ? (
              <button
                type="button"
                onClick={onRetry}
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 font-body rtl:font-arabic text-[16px] font-bold text-action-foreground bg-action-primary border-0 rounded-full cursor-pointer no-underline shadow-primary [transition:background-color_var(--motion-fast),_box-shadow_var(--motion-fast)] enabled:hover:bg-action-hover enabled:active:bg-action-pressed enabled:active:shadow-none disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed disabled:shadow-none h-12 py-0 px-8"
              >
                <RotateCcwIcon size={18} />
                <span>{t('sessionFlow.tryAgain')}</span>
              </button>
            ) : null}

            {onViewProgress && (
              <button
                type="button"
                onClick={onViewProgress}
                disabled={busy}
                className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control bg-surface px-6 font-bold text-ink hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t('results.viewProgress')}
              </button>
            )}

            <button
              type="button"
              onClick={onContinue}
              disabled={busy}
              className={
                canGoToNextLesson || !courseEffect.lessonCompleted
                  ? 'inline-flex items-center justify-center gap-2 font-body rtl:font-arabic text-[16px] font-bold text-ink bg-surface border-2 border-border-control rounded-full cursor-pointer no-underline [transition:background-color_var(--motion-fast),_border-color_var(--motion-fast)] enabled:hover:bg-subtle enabled:hover:border-ink disabled:border-border-subtle disabled:text-disabled-text disabled:cursor-not-allowed h-12 py-0 px-6'
                  : 'inline-flex items-center justify-center gap-2 font-body rtl:font-arabic text-[16px] font-bold text-action-foreground bg-action-primary border-0 rounded-full cursor-pointer no-underline shadow-primary [transition:background-color_var(--motion-fast),_box-shadow_var(--motion-fast)] enabled:hover:bg-action-hover enabled:active:bg-action-pressed enabled:active:shadow-none disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed disabled:shadow-none h-12 py-0 px-8'
              }
            >
              <span>{t('sessionFlow.backToCoursePath')}</span>
              <ArrowRightIcon
                size={18}
                className={[isRTL ? 'rotate-180' : 'transform-none']
                  .filter(Boolean)
                  .join(' ')}
              />
            </button>
          </>
        ) : isGuest ? (
          <>
            <button
              type="button"
              onClick={onRetry}
              disabled={busy}
              className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-border-control bg-surface px-6 font-body text-[16px] font-bold text-ink rtl:font-arabic hover:border-ink hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RotateCcwIcon size={18} />
              <span>{t('sessionFlow.practiceAgain')}</span>
            </button>

            {onNextPassage && (
              <button
                type="button"
                onClick={onNextPassage}
                disabled={busy}
                className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full border-2 border-border-control bg-surface px-6 font-body text-[16px] font-bold text-ink rtl:font-arabic hover:border-learning-accent hover:bg-learning-soft hover:text-learning-strong disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>{t('guest.tryAnotherPassage')}</span>
              </button>
            )}

            {onGuestRegister && (
              <button
                type="button"
                onClick={onGuestRegister}
                disabled={busy}
                className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-action-primary px-8 font-body text-[16px] font-bold text-action-foreground shadow-primary rtl:font-arabic hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>{t('guest.createAccountToSave')}</span>
                <ArrowRightIcon
                  size={18}
                  className={isRTL ? 'rotate-180' : 'transform-none'}
                />
              </button>
            )}

            <button
              type="button"
              onClick={onContinue}
              disabled={busy}
              className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full border border-border-subtle bg-surface px-5 text-sm font-bold text-muted hover:border-border-control hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t('guest.backToGuestPractice')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onRetry}
              disabled={busy}
              className={
                result.passed === false
                  ? 'inline-flex items-center justify-center gap-2 font-body rtl:font-arabic text-[16px] font-bold text-action-foreground bg-action-primary border-0 rounded-full cursor-pointer no-underline shadow-primary [transition:background-color_var(--motion-fast),_box-shadow_var(--motion-fast)] enabled:hover:bg-action-hover enabled:active:bg-action-pressed enabled:active:shadow-none disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed disabled:shadow-none h-12 py-0 px-8'
                  : 'inline-flex items-center justify-center gap-2 font-body rtl:font-arabic text-[16px] font-bold text-ink bg-surface border-2 border-border-control rounded-full cursor-pointer no-underline [transition:background-color_var(--motion-fast),_border-color_var(--motion-fast)] enabled:hover:bg-subtle enabled:hover:border-ink disabled:border-border-subtle disabled:text-disabled-text disabled:cursor-not-allowed h-12 py-0 px-6'
              }
            >
              <RotateCcwIcon size={18} />
              <span>
                {result.passed === false
                  ? t('sessionFlow.tryAgain')
                  : t('sessionFlow.practiceAgain')}
              </span>
            </button>

            {onViewProgress && (
              <button
                type="button"
                onClick={onViewProgress}
                disabled={busy}
                className="inline-flex min-h-12 items-center justify-center rounded-control border border-border-control bg-surface px-6 font-bold text-ink hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t('results.viewProgress')}
              </button>
            )}

            <button
              type="button"
              onClick={onContinue}
              disabled={busy}
              className={
                result.passed === false
                  ? 'inline-flex items-center justify-center gap-2 font-body rtl:font-arabic text-[16px] font-bold text-ink bg-surface border-2 border-border-control rounded-full cursor-pointer no-underline [transition:background-color_var(--motion-fast),_border-color_var(--motion-fast)] enabled:hover:bg-subtle enabled:hover:border-ink disabled:border-border-subtle disabled:text-disabled-text disabled:cursor-not-allowed h-12 py-0 px-6'
                  : 'inline-flex items-center justify-center gap-2 font-body rtl:font-arabic text-[16px] font-bold text-action-foreground bg-action-primary border-0 rounded-full cursor-pointer no-underline shadow-primary [transition:background-color_var(--motion-fast),_box-shadow_var(--motion-fast)] enabled:hover:bg-action-hover enabled:active:bg-action-pressed enabled:active:shadow-none disabled:bg-disabled-bg disabled:text-disabled-text disabled:cursor-not-allowed disabled:shadow-none h-12 py-0 px-8'
              }
            >
              <span>{t('sessionFlow.returnToDashboard')}</span>
              <ArrowRightIcon
                size={18}
                className={[isRTL ? 'rotate-180' : 'transform-none']
                  .filter(Boolean)
                  .join(' ')}
              />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
