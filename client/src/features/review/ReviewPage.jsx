/**
 * Live spaced-repetition review queue derived from server key evidence.
 * Launches official server review sessions for due mastered keys or adaptive
 * practice for weak keys through the shared typing UI.
 */
import { useNavigate } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation.js';
import { useReviews } from './hooks/useReviews.js';
import { Loading } from '../../components/Loading.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';
import { ErrorMessage } from '../../components/ErrorMessage.jsx';
import {
  PlayIcon,
  AlertCircleIcon,
  CheckIcon,
  ArrowRightIcon,
} from '../../components/ui/Icons.jsx';

export function ReviewPage({ onStartReview }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    queue,
    isPending,
    isError,
    error,
    refetch,
  } = useReviews();

  const handleLaunchCombinedReview = () => {
    if (!queue || queue.dueItems.length === 0) return;
    if (typeof onStartReview === 'function') {
      onStartReview({
        mode: 'review',
        serverReview: true,
        focusKeys: queue.dueItems.map((item) => item.key),
      });
    }
  };

  const handleLaunchSingleKeyReview = (item) => {
    if (typeof onStartReview === 'function') {
      onStartReview({
        mode: 'review',
        serverReview: true,
        focusKeys: [item.key],
      });
    }
  };

  if (isPending) {
    return <Loading labelKey="review.loading" />;
  }

  if (isError) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <ErrorMessage error={error} onRetry={refetch} />
      </div>
    );
  }

  const dueItems = queue?.dueItems ?? [];
  const weakWords = queue?.weakWords ?? [];
  const insufficientItems = queue?.insufficientCoverageItems ?? [];

  return (
    <div className="tf-page-enter mx-auto max-w-5xl px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="tf-reveal mb-7 flex flex-col items-start justify-between gap-4 rounded-[20px] border border-border-subtle bg-[#242E3E] p-6 text-[#F5F3F0] shadow-card sm:flex-row sm:items-end sm:p-7">
        <div className="relative z-1">
          <h1 className="font-display text-[32px] font-extrabold leading-[44px] tracking-tight text-[#F5F3F0] max-md:text-[24px] max-md:leading-[32px]">
            {t('review.title') || 'Spaced Review Queue'}
          </h1>
          <p className="mt-1.5 text-base text-[#F5F3F0]/85">
            {queue?.reason ||
              t('review.description') ||
              'Reinforce weak or due keys selected from your shared server evidence.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/progress')}
          className="tf-pressable relative z-1 inline-flex min-h-11 items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 text-sm font-bold text-[#F5F3F0] transition-colors hover:bg-white/20"
        >
          <span>{t('review.viewKeyboardMap') || 'Inspect Keyboard Map'}</span>
          <ArrowRightIcon size={14} className="rtl:rotate-180" aria-hidden="true" />
        </button>
      </div>

      {/* Target Weak Words Section */}
      {weakWords.length > 0 && (
        <section
          aria-labelledby="weak-words-heading"
          className="mb-8 rounded-card border border-border-subtle bg-surface p-5 shadow-xs"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="weak-words-heading" className="font-display text-base font-bold text-ink">
              {t('review.weakWordsHeading') || 'Target Words for Weak Keys'}
            </h2>
            <span className="text-xs text-muted">
              {t('review.weakWordsHint') || 'Generated review sessions drill words like these'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2" dir="ltr">
            {weakWords.map((word) => (
              <span
                key={word}
                className="rounded-control border border-border-control bg-page px-3 py-1 font-mono text-sm font-semibold text-ink"
              >
                {word}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Due & Weak Reviews Section */}
      <section aria-labelledby="due-reviews-heading" className="mb-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="due-reviews-heading" className="font-display text-lg font-bold text-ink">
            {t('review.dueHeading') || 'Due & Weak Keys'} ({dueItems.length})
          </h2>

          {dueItems.length > 0 && (
            <button
              type="button"
              onClick={handleLaunchCombinedReview}
              className="inline-flex min-h-10 items-center gap-2 rounded-full bg-action-primary px-5 text-sm font-bold text-action-foreground shadow-sm transition hover:bg-action-hover"
            >
              <PlayIcon size={15} aria-hidden="true" />
              <span>{t('review.startAllDue') || 'Start Due Review Session'}</span>
            </button>
          )}
        </div>

        {dueItems.length === 0 ? (
          <EmptyState
            title={
              insufficientItems.length > 0
                ? t('review.noDueInsufficientTitle') || 'No Reviews Due Yet'
                : t('review.emptyTitle') || 'All Reviews Caught Up'
            }
            description={
              insufficientItems.length > 0
                ? t('review.noDueInsufficientDesc') ||
                  'Your recorded keys have no weak regressions yet. See below for keys that still need more practice samples.'
                : t('review.emptyDesc') ||
                  'Every tracked key is within its retention window. Continue practicing lessons to expand your skill map.'
            }
            actionLabel={t('review.goToPractice') || 'Go to Adaptive Practice'}
            onAction={() => navigate('/practice')}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {dueItems.map((item) => {
              const isWeak = item.status === 'weak';
              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between rounded-card border border-border-subtle bg-surface p-5 shadow-card"
                >
                  <div>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <kbd
                          dir="ltr"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-control border border-border-control bg-page font-mono text-lg font-extrabold uppercase text-ink shadow-xs"
                        >
                          {item.key}
                        </kbd>
                        <div>
                          <h3 className="font-bold text-ink">{item.label}</h3>
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              isWeak
                                ? 'bg-error-soft text-error-text'
                                : 'bg-warning-soft text-warning-text'
                            }`}
                          >
                            {isWeak
                              ? t('review.statusWeak') || 'Weak Key'
                              : t('review.statusDue') || 'Retention Due'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <p className="mb-4 text-sm text-muted">{item.reason}</p>

                    <dl className="mb-4 grid grid-cols-3 gap-2 rounded-control bg-page p-3 text-center text-xs">
                      <div>
                        <dt className="text-muted">{t('dashboard.rawAccuracy') || 'Accuracy'}</dt>
                        <dd className="mt-0.5 font-mono font-bold text-ink" dir="ltr">
                          {item.accuracy == null ? '—' : `${item.accuracy}%`}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">{t('learningPath.averageLatency') || 'Latency'}</dt>
                        <dd className="mt-0.5 font-mono font-bold text-ink" dir="ltr">
                          {item.latencyMs == null ? '—' : `${item.latencyMs} ms`}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted">{t('review.samplesLabel') || 'Samples'}</dt>
                        <dd className="mt-0.5 font-mono font-bold text-ink" dir="ltr">
                          {item.sampleCount}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleLaunchSingleKeyReview(item)}
                    className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-control border border-border-control bg-surface px-4 text-sm font-bold text-ink transition hover:border-action-primary hover:text-action-primary"
                  >
                    <PlayIcon size={14} aria-hidden="true" />
                    <span>{t('review.practiceThisKey') || 'Review This Key'}</span>
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Insufficient Evidence / Coverage Explanations Section */}
      {insufficientItems.length > 0 && (
        <section
          aria-labelledby="insufficient-coverage-heading"
          className="rounded-card border border-border-subtle bg-surface p-6 shadow-xs"
        >
          <div className="mb-3 flex items-center gap-2">
            <AlertCircleIcon size={18} className="shrink-0 text-muted" aria-hidden="true" />
            <h2 id="insufficient-coverage-heading" className="font-display text-lg font-bold text-ink">
              {t('review.insufficientHeading') || 'Keys With Insufficient Evidence'} ({insufficientItems.length})
            </h2>
          </div>
          <p className="mb-4 text-sm text-muted">
            {t('review.insufficientExplanation') ||
              'TypeFlow never guesses mastery or weakness when sample counts are too small. Complete standard lessons containing these keys to collect enough evidence.'}
          </p>

          <div className="space-y-3">
            {insufficientItems.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-dashed border-border-subtle bg-page/60 p-3.5"
              >
                <div className="flex items-center gap-3">
                  <kbd
                    dir="ltr"
                    className="inline-flex h-9 w-9 items-center justify-center rounded border border-border-subtle bg-surface font-mono text-sm font-bold uppercase text-muted"
                  >
                    {item.key}
                  </kbd>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-ink">{item.label}</span>
                      <span className="rounded bg-subtle px-2 py-0.5 text-[11px] font-bold text-muted">
                        {t('review.statusInsufficient') || 'Insufficient Coverage'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">{item.reason}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-muted" dir="ltr">
                  <CheckIcon size={13} aria-hidden="true" />
                  <span>
                    {item.sampleCount} / {item.requiredSamples}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
