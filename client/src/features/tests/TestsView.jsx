/**
 * Tests view: timed test mode selection (FE-20).
 *
 * Renders the timed test card so the student can select a duration.
 * Mode policy (durations, pause rules, eligibility) comes entirely from the
 * server; this view only presents server-defined options and clearly shows
 * "unavailable" when a mode's backend contract is not yet live.
 *
 * The useTests hook owns the duration-selection state and builds the correct
 * session-start options when the backend is ready to receive them.
 */
import { useTranslation } from '../../i18n/useTranslation.js';
import { useTests } from './hooks/useTests.js';

export function TestsView({ onStartTimed } = {}) {
  const { t } = useTranslation();
  const {
    timedDurations,
    selectedDuration,
    selectDuration,
    canStartTimed,
    buildTimedSessionOptions,
  } = useTests();

  return (
    <div className="max-w-220 my-0 mx-auto">
      <h1 className="font-display rtl:font-arabic text-[32px] leading-[44px] font-bold max-md:text-[24px] max-md:leading-[32px] mb-2">
        {t('test.title')}
      </h1>
      <p className="text-[16px] leading-[26px] font-normal text-muted mb-8">
        {t('test.description')}
      </p>

      <div className="grid grid-cols-[repeat(auto-fit,_minmax(min(100%,_340px),_1fr))] gap-6">

        {/* ── Timed Test Card ───────────────────────────────────────────── */}
        <div className="bg-surface border border-border-subtle rounded-card p-4 shadow-card [transition:translate_var(--motion-fast),_box-shadow_var(--motion-fast),_border-color_var(--motion-fast)] sm:p-6">
          <div className="text-[28px] mb-3" aria-hidden="true">⏱️</div>

          <h2 className="font-display rtl:font-arabic leading-[34px] font-bold text-[20px] mb-2">
            {t('test.timedTitle')}
          </h2>
          <p className="text-[14px] text-muted mb-5">
            {t('test.timedDescription')}
          </p>

          {/* Unavailable banner while BE-04 is pending */}
          {!canStartTimed && (
            <p
              role="note"
              className="mb-5 rounded-control bg-warning-soft p-3 text-sm text-warning-text"
            >
              {t('test.unavailable')}
            </p>
          )}

          {/* Duration selector — rendered but disabled until the API is ready */}
          <div className="mb-6">
            <span className="text-[13px] font-bold block mb-2">
              {t('test.duration')}
            </span>
            <div className="flex gap-2.5" role="group" aria-label={t('test.duration')}>
              {timedDurations.map((d) => {
                const isSelected = d === selectedDuration;
                return (
                  <button
                    key={d}
                    type="button"
                    disabled={!canStartTimed}
                    onClick={() => selectDuration(d)}
                    aria-pressed={isSelected}
                    className={[
                      'min-h-11 flex-1 rounded-control border-2 font-bold transition-colors',
                      canStartTimed
                        ? isSelected
                          ? 'border-learning-accent bg-learning-soft text-learning-strong'
                          : 'border-border-control bg-surface text-ink hover:border-ink hover:bg-subtle'
                        : 'border-border-subtle bg-disabled-bg text-disabled-text',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    {d} {t(d > 1 ? 'test.minutes' : 'test.minute')}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={!canStartTimed}
            onClick={() => onStartTimed?.(buildTimedSessionOptions())}
            className={[
              'inline-flex min-h-12 w-full items-center justify-center rounded-control px-6 font-bold',
              canStartTimed
                ? 'bg-action-primary text-action-foreground shadow-primary hover:bg-action-hover active:bg-action-pressed active:shadow-none'
                : 'bg-disabled-bg text-disabled-text',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <span>
              {canStartTimed ? t('test.startTimed') : t('test.unavailableAction')}
            </span>
          </button>
        </div>

      </div>
    </div>
  );
}