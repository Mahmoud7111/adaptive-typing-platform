/**
 * Reusable course entry-check invitation card (FE-17, SYS-60, SYS-61).
 * Surfaces reused compatible shared evidence, targeted entry checks, or approved
 * beginner entry when placement was declined — never granting XP or unlocking prerequisites locally.
 */
import { useNavigate } from 'react-router-dom';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { useCourseEntryCheck } from '../../placement/hooks/usePlacement.js';
import { ShieldIcon, PlayIcon, CheckIcon, ArrowRightIcon } from '../../../components/ui/Icons.jsx';

export function CourseEntryCheck({ courseId, onStartTargetedCheck }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { entryCheck, isPending } = useCourseEntryCheck(courseId);

  if (isPending || !entryCheck || entryCheck.status === 'not_needed') {
    return null;
  }

  const isReused = entryCheck.status === 'reused_evidence';
  const isTargeted = entryCheck.status === 'targeted_check' || entryCheck.status === 'eligible';

  return (
    <section
      aria-label={t('courses.entryCheckTitle') || 'Course Entry Check'}
      className={`mb-6 rounded-card border p-4 shadow-xs ${
        isReused
          ? 'border-learning-accent/30 bg-terrace-blue'
          : isTargeted
            ? 'border-learning-accent/40 bg-learning-soft/30'
            : 'border-border-subtle bg-subtle/50'
      }`}
    >
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          {isReused ? (
            <CheckIcon
              size={18}
              className="mt-0.5 shrink-0 text-learning-strong"
              aria-hidden="true"
            />
          ) : (
            <ShieldIcon
              size={18}
              className="mt-0.5 shrink-0 text-learning-strong"
              aria-hidden="true"
            />
          )}

          <div>
            <h3 className="text-sm font-bold text-ink">
              {isReused
                ? t('courses.entryCheckReusedTitle') || 'Compatible Shared Evidence Reused'
                : isTargeted
                  ? t('courses.entryCheckTargetedTitle') || 'Optional Course Entry Check Available'
                  : t('courses.entryCheckSkippedTitle') || 'Approved Beginner Entry Active'}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">{entryCheck.reason}</p>

            {entryCheck.reusedKeys?.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5" dir="ltr">
                <span className="text-[11px] font-semibold text-muted">
                  {t('courses.entryCheckReusedKeys') || 'Verified keys'}:
                </span>
                {entryCheck.reusedKeys.map((k) => (
                  <kbd
                    key={k}
                    className="rounded border border-border-subtle bg-surface px-1.5 py-0.5 font-mono text-[11px] font-bold uppercase text-ink"
                  >
                    {k}
                  </kbd>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {isTargeted && (
            <button
              type="button"
              onClick={() => {
                if (typeof onStartTargetedCheck === 'function') {
                  onStartTargetedCheck(entryCheck);
                } else {
                  navigate('/placement');
                }
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-action-primary px-4 text-xs font-bold text-action-foreground hover:bg-action-hover"
            >
              <PlayIcon size={13} aria-hidden="true" />
              <span>{t('courses.entryCheckStartAction') || 'Open Entry Check'}</span>
            </button>
          )}

          {!isTargeted && (
            <button
              type="button"
              onClick={() => navigate('/placement')}
              className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border-control bg-surface px-3.5 text-xs font-bold text-ink hover:bg-subtle"
            >
              <span>{t('courses.entryCheckReviewStatus') || 'Placement Details'}</span>
              <ArrowRightIcon size={13} className="rtl:rotate-180" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
