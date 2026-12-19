/**
 * Official session result view: implements the Figma "07 Official result"
 * (node 4:8) layout — start-aligned completion header with Official result
 * authority pill, paper-ruled four-metric performance band, marked passage
 * evidence alongside confirmed rewards, and 12px-radius primary/secondary
 * controls — rendering strictly server-scored or explicitly labelled fixtures.
 */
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
 * Render saved server results or explicitly labelled fixtures; never calculate rewards here.
 *
 * @param {object} props Component properties.
 * @returns {import('react').ReactElement} Official result summary.
 */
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

  /** Format a display value/unit without turning absent evidence into zero. */
  function formatMetric(value, suffix = '') {
    const formatted = formatMetricNumber(value);
    if (formatted === null) {
      return t('dashboard.unavailable');
    }
    return `${formatted}${suffix}`;
  }

  const hasEvidence =
    expectedCharacters.length > 0 || typedCharacters.length > 0;
  const hasRewardsOrReason =
    isOfficial &&
    ((showRewards &&
      (Number.isFinite(xpEarned) || Number.isFinite(streakDays))) ||
      Boolean(reason));

  const primaryBtnClass =
    'tf-btn-shine tf-pressable inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-control bg-action-primary px-7 font-body text-[16px] font-bold text-action-foreground no-underline rtl:font-arabic hover:bg-action-hover active:bg-action-pressed disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-text';

  const secondaryBtnClass =
    'tf-pressable inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-control border border-border-control bg-surface px-6 font-body text-[16px] font-bold text-ink no-underline rtl:font-arabic hover:border-learning-accent hover:bg-subtle disabled:cursor-not-allowed disabled:border-border-subtle disabled:text-disabled-text';

  return (
    <div className="tf-page-enter mx-auto my-0 max-w-[960px] px-4 py-8">
      {/* Start-aligned completion & authority header matching Figma 4:8 (node 9:486) */}
      <header className="mb-6 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-[32px] leading-[44px] font-bold max-md:text-[24px] max-md:leading-[32px] rtl:font-arabic">
            {t('results.completedTitle')}
          </h1>
          <div className="inline-flex items-center gap-2 rounded-full bg-success-soft px-3.5 py-1.5 text-sm font-bold text-success-text">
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
        <p className="text-base leading-[26px] text-muted">
          {isGuest
            ? t('guest.resultDescription')
            : isOfficial
              ? t('results.officialDescription')
              : t('results.developmentSampleDescription')}
        </p>
      </header>

      {/* Paper-ruled official metrics band matching Figma 4:8 (node 9:492) */}
      <section
        aria-label={t('results.officialResult')}
        className="relative mb-6 overflow-hidden rounded-[4px] border border-border-subtle bg-surface p-5 shadow-card sm:p-6"
      >
        <span className="tf-paper-margin-rule" aria-hidden="true" />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0">
            <div className="mb-1 text-xs font-bold tracking-wider text-muted uppercase">
              {t('dashboard.netSpeed')}
            </div>
            <div
              dir="ltr"
              className="font-mono text-[32px] leading-[40px] font-bold [font-variant-numeric:tabular-nums] text-ink"
            >
              {formatMetric(result.netWpm)}
            </div>
          </div>

          <div className="min-w-0">
            <div className="mb-1 text-xs font-bold tracking-wider text-muted uppercase">
              {t('typing.wpm')}
            </div>
            <div
              dir="ltr"
              className="font-mono text-[32px] leading-[40px] font-bold [font-variant-numeric:tabular-nums] text-learning-strong"
            >
              {formatMetric(result.grossWpm ?? result.netWpm)}
            </div>
          </div>

          <div className="min-w-0">
            <div className="mb-1 text-xs font-bold tracking-wider text-muted uppercase">
              {t('typing.rawAccuracy')}
            </div>
            <div
              dir="ltr"
              className={[
                'font-mono text-[32px] leading-[40px] font-bold [font-variant-numeric:tabular-nums]',
                result.rawAccuracy == null
                  ? 'text-muted'
                  : 'text-learning-strong',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {formatMetric(result.rawAccuracy, '%')}
            </div>
          </div>

          <div className="min-w-0">
            <div className="mb-1 text-xs font-bold tracking-wider text-muted uppercase">
              {t('typing.finalAccuracy')}
            </div>
            <div
              dir="ltr"
              className="font-mono text-[32px] leading-[40px] font-bold [font-variant-numeric:tabular-nums] text-ink"
            >
              {formatMetric(result.finalAccuracy, '%')}
            </div>
          </div>
        </div>
      </section>

      {/* Evidence sheet & confirmed rewards matching Figma 4:8 (node 9:508) */}
      {(hasEvidence || hasRewardsOrReason) && (
        <div
          className={`mb-6 grid grid-cols-1 gap-5 ${
            hasEvidence && hasRewardsOrReason
              ? 'lg:grid-cols-[minmax(0,_1fr)_320px]'
              : ''
          }`}
        >
          {hasEvidence && (
            <section
              className="relative overflow-hidden rounded-[4px] border border-border-subtle bg-selected-key-evidence p-5 sm:p-6"
              aria-labelledby="session-evidence-title"
            >
              <span className="tf-paper-margin-rule" aria-hidden="true" />
              <h2
                id="session-evidence-title"
                className="mb-2 font-display text-xl font-bold text-ink"
              >
                {t('results.sessionEvidence')}
              </h2>
              <p className="mb-4 text-sm text-muted">
                {t('results.sessionEvidenceHelp')}
              </p>
              <p
                className="wrap-anywhere rounded-control border border-border-subtle bg-worked-paper p-4 font-mono text-lg leading-9 [font-variant-ligatures:none]"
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
                      className={
                        isMistake
                          ? 'rounded-sm bg-error-soft text-error-text underline decoration-double decoration-2 underline-offset-4'
                          : 'text-ink'
                      }
                      aria-label={
                        isMistake
                          ? t('results.typedInsteadOf', {
                              typed:
                                entered === ' ' ? t('typing.spaceKey') : entered,
                              expected:
                                expected === ' '
                                  ? t('typing.spaceKey')
                                  : expected,
                            })
                          : undefined
                      }
                    >
                      {entered === ' ' && isMistake ? '␣' : entered}
                    </span>
                  );
                })}
              </p>
            </section>
          )}

          {hasRewardsOrReason && (
            <section
              aria-label={t('results.rewardsEarned')}
              className="flex flex-col justify-between gap-4 rounded-card border border-border-subtle bg-surface p-5 sm:p-6"
            >
              {showRewards &&
                (Number.isFinite(xpEarned) || Number.isFinite(streakDays)) && (
                  <div>
                    <div className="mb-3 flex items-center gap-2 text-reward-text">
                      <TrophyIcon size={20} />
                      <span className="text-[15px] font-bold">
                        {t('results.rewardsEarned')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {Number.isFinite(xpEarned) && (
                        <div className="flex items-center gap-2 rounded-full bg-reward-soft px-3.5 py-2 text-sm font-bold text-reward-text">
                          <span>{t('results.xpEarned', { count: xpEarned })}</span>
                        </div>
                      )}
                      {Number.isFinite(streakDays) && (
                        <div className="flex items-center gap-2 rounded-full bg-streak-panel px-3.5 py-2 text-sm font-bold text-streak-text">
                          <FlameIcon size={17} />
                          <span>
                            {t('results.streakMaintained', {
                              days: streakDays,
                            })}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

              {reason && (
                <div className="rounded-control bg-subtle p-4">
                  <div className="mb-1.5 text-sm font-bold text-ink">
                    {t('results.whyPractice')}
                  </div>
                  <p className="m-0 text-sm leading-relaxed text-muted">
                    {reason}
                  </p>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Next-step action panel matching Figma 4:8 (node 9:530, deep-green band) */}
      <div className="rounded-[4px] border border-border-subtle bg-[#203A31] p-5 text-[#F5F3F0] sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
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
                  className={primaryBtnClass}
                >
                  <span>{t('sessionFlow.nextLesson')}</span>
                  <ArrowRightIcon
                    size={18}
                    className={isRTL ? 'rotate-180' : 'transform-none'}
                  />
                </button>
              ) : !courseEffect.lessonCompleted ? (
                <button
                  type="button"
                  onClick={onRetry}
                  disabled={busy}
                  className={primaryBtnClass}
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
                  className={secondaryBtnClass}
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
                    ? secondaryBtnClass
                    : primaryBtnClass
                }
              >
                <span>{t('sessionFlow.backToCoursePath')}</span>
                <ArrowRightIcon
                  size={18}
                  className={isRTL ? 'rotate-180' : 'transform-none'}
                />
              </button>
            </>
          ) : isGuest ? (
            <>
              <button
                type="button"
                onClick={onRetry}
                disabled={busy}
                className={secondaryBtnClass}
              >
                <RotateCcwIcon size={18} />
                <span>{t('sessionFlow.practiceAgain')}</span>
              </button>

              {onNextPassage && (
                <button
                  type="button"
                  onClick={onNextPassage}
                  disabled={busy}
                  className={secondaryBtnClass}
                >
                  <span>{t('guest.tryAnotherPassage')}</span>
                </button>
              )}

              {onGuestRegister && (
                <button
                  type="button"
                  onClick={onGuestRegister}
                  disabled={busy}
                  className={primaryBtnClass}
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
                className={secondaryBtnClass}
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
                  result.passed === false ? primaryBtnClass : secondaryBtnClass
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
                  className={secondaryBtnClass}
                >
                  {t('results.viewProgress')}
                </button>
              )}

              <button
                type="button"
                onClick={onContinue}
                disabled={busy}
                className={
                  result.passed === false ? secondaryBtnClass : primaryBtnClass
                }
              >
                <span>{t('sessionFlow.returnToDashboard')}</span>
                <ArrowRightIcon
                  size={18}
                  className={isRTL ? 'rotate-180' : 'transform-none'}
                />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
