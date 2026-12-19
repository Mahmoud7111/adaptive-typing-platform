/**
 * Interactive and accessible lesson node representing progression status on a
 * course path. Uses the Figma "05 Course learning path" (node 4:6) sculpted
 * 82x72 switch-housing SVGs and 58px inset key faces while preserving all
 * status badges, focus keys, completion criteria, and keyboard actions.
 */
import { useTranslation } from '../../../i18n/useTranslation.js';
import {
  CheckIcon,
  PlayIcon,
  LockIcon,
  ArrowRightIcon,
  RotateCcwIcon,
  ShieldIcon,
} from '../../../components/ui/Icons.jsx';

/**
 * Renders a single lesson node within a course unit.
 *
 * @param {object} props Component properties.
 * @param {object} props.lesson Lesson node data.
 * @param {(lesson: object) => void} props.onStart Callback when start/resume/review is triggered.
 * @param {boolean} [props.disabled=false] External lock or busy override.
 * @returns {import('react').ReactElement} Lesson row with sculpted keycap.
 */
export function LessonNode({ lesson, onStart, disabled = false }) {
  const { t } = useTranslation();

  const isCompleted = lesson.status === 'completed';
  const isInProgress = lesson.status === 'in-progress';
  const isAvailable = lesson.status === 'available';
  const isLocked = lesson.status === 'locked';
  const isPlacementExempt = lesson.status === 'placement-exempt';
  const isNext = Boolean(lesson.isNextAction);
  const isActiveNode = isNext || isInProgress;

  const statusBadge = (() => {
    if (isCompleted) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-success-text/20 bg-success-soft px-2.5 py-0.5 text-xs font-bold text-success-text">
          <CheckIcon size={12} aria-hidden="true" />
          <span>{t('courses.nodeCompleted')}</span>
        </span>
      );
    }
    if (isInProgress) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-learning-accent px-2.5 py-0.5 text-xs font-bold text-learning-foreground shadow-sm">
          <PlayIcon size={12} aria-hidden="true" />
          <span>{t('courses.nodeInProgress')}</span>
        </span>
      );
    }
    if (isPlacementExempt) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-learning-accent/30 bg-terrace-blue px-2.5 py-0.5 text-xs font-bold text-learning-strong">
          <ShieldIcon size={12} aria-hidden="true" />
          <span>{t('courses.nodePlacementExempt')}</span>
        </span>
      );
    }
    if (isAvailable) {
      return (
        <span className="inline-flex items-center rounded-full border border-learning-accent/30 bg-learning-soft px-2.5 py-0.5 text-xs font-semibold text-learning-strong">
          <span>{t('courses.nodeAvailable')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-subtle px-2.5 py-0.5 text-xs font-medium text-muted">
        <LockIcon size={12} aria-hidden="true" />
        <span>{t('courses.nodeLocked')}</span>
      </span>
    );
  })();

  const typeLabels = {
    lesson: t('courses.lessonLabel'),
    practice: t('courses.practiceLabel'),
    checkpoint: t('courses.checkpointLabel'),
    review: t('courses.reviewLabel'),
  };

  const actionText = (() => {
    if (isInProgress) {
      return t('courses.resumeLesson');
    }
    if (isCompleted) {
      return t('courses.reviewLesson');
    }
    if (isPlacementExempt) {
      return t('courses.reviewLesson');
    }
    return t('courses.startLesson');
  })();

  const handleAction = () => {
    if (isLocked || disabled) {
      return;
    }
    onStart(lesson);
  };

  const sculptedVariant = isActiveNode
    ? 'current'
    : isCompleted
      ? 'completed'
      : isLocked
        ? 'locked'
        : 'available';

  const housingSrc =
    sculptedVariant === 'current'
      ? '/brand/figma/dfe241f6e9cfcd33.svg'
      : sculptedVariant === 'completed'
        ? '/brand/figma/276b5261ed6c79fc.svg'
        : sculptedVariant === 'locked'
          ? '/brand/figma/50a8b4b05f8e4dce.svg'
          : '/brand/figma/1b2d8ce9ec1740f1.svg';

  const keyFaceLegend =
    lesson.type === 'checkpoint'
      ? 'Unit'
      : lesson.keysIntroduced?.length > 0
        ? lesson.keysIntroduced
            .slice(0, 2)
            .map((k) => k.toLowerCase())
            .join(' ')
        : String(lesson.lessonIndex);

  return (
    <div className="relative flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
      {/* Sculpted 3D switch housing & keycap node matching Figma 05 Course learning path */}
      <button
        type="button"
        disabled={isLocked || disabled}
        onClick={handleAction}
        aria-label={`${lesson.title}: ${actionText}`}
        dir="ltr"
        lang="en"
        className={`tf-sculpted-key tf-sculpted-key--${sculptedVariant} relative z-10 rounded-[7px] border-0 bg-transparent p-0 ${
          isLocked || disabled ? 'cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <img
          src={housingSrc}
          alt=""
          width="82"
          height="72"
          decoding="async"
          aria-hidden="true"
          className="tf-sculpted-key__housing"
        />
        <span className="tf-sculpted-key__face text-lg">{keyFaceLegend}</span>
      </button>

      {/* Lesson Info & Action Card */}
      <div
        className={`flex min-w-0 flex-1 w-full flex-col items-start justify-between gap-4 rounded-card border p-4 transition-colors sm:flex-row sm:items-center ${
          isNext
            ? 'border-learning-accent bg-surface shadow-card ring-1 ring-learning-accent/20'
            : isLocked
              ? 'border-border-subtle/70 bg-surface/85'
              : isPlacementExempt
                ? 'border-learning-accent/30 bg-surface'
                : 'border-border-subtle bg-surface hover:border-learning-accent/50'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted">
              #{lesson.lessonIndex}
            </span>
            <span className="rounded border border-border-subtle bg-page px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider text-muted uppercase">
              {typeLabels[lesson.type] || lesson.type}
            </span>
            {statusBadge}
          </div>

          <h4
            dir="auto"
            className={`font-display text-[15px] leading-snug font-bold break-words ${
              isNext
                ? 'text-learning-strong'
                : isLocked
                  ? 'text-muted'
                  : 'text-ink'
            }`}
          >
            {lesson.title}
          </h4>

          {lesson.reason && (
            <p
              className={`mt-1 text-xs leading-relaxed ${
                isLocked
                  ? 'text-muted italic'
                  : isPlacementExempt
                    ? 'text-learning-strong'
                    : isCompleted
                      ? 'text-success-text'
                      : 'text-muted'
              }`}
            >
              {lesson.reason}
            </p>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-muted">
            {lesson.keysIntroduced?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] font-medium text-muted">
                  {t('courses.keysFocus')}:
                </span>
                <span
                  dir="ltr"
                  className="flex flex-wrap gap-1 [unicode-bidi:isolate]"
                >
                  {lesson.keysIntroduced.map((key) => (
                    <kbd
                      key={key}
                      className="inline-block rounded border border-border-subtle bg-page px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink shadow-xs"
                    >
                      {key.toUpperCase()}
                    </kbd>
                  ))}
                </span>
              </div>
            )}

            {lesson.completionCriteria && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                {lesson.completionCriteria.minAccuracy && (
                  <span className="inline-flex items-center gap-1">
                    <span
                      dir="ltr"
                      className="font-mono font-semibold text-ink [unicode-bidi:isolate]"
                    >
                      {lesson.completionCriteria.minAccuracy}%
                    </span>{' '}
                    <span>{t('courses.minAccuracy')}</span>
                  </span>
                )}
                {lesson.completionCriteria.targetWpm && (
                  <span className="inline-flex items-center gap-1">
                    <span
                      dir="ltr"
                      className="font-mono font-semibold text-ink [unicode-bidi:isolate]"
                    >
                      {lesson.completionCriteria.targetWpm} WPM
                    </span>{' '}
                    <span>{t('courses.targetWpm')}</span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="w-full shrink-0 self-end pt-2 sm:w-auto sm:self-center sm:pt-0">
          {isLocked ? (
            <button
              type="button"
              disabled
              className="inline-flex min-h-11 w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-control border border-border-subtle bg-subtle px-4 py-2 text-xs font-bold text-disabled-text sm:w-auto"
              aria-disabled="true"
            >
              <LockIcon size={14} aria-hidden="true" />
              <span>{t('courses.nodeLocked')}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={handleAction}
              className={`tf-pressable inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control px-5 py-2 text-xs font-bold transition-colors sm:w-auto ${
                isNext
                  ? 'bg-action-primary text-action-foreground shadow-primary hover:bg-action-hover'
                  : isCompleted || isPlacementExempt
                    ? 'border border-border-control bg-surface text-ink hover:bg-subtle'
                    : 'bg-action-primary text-action-foreground hover:bg-action-hover'
              }`}
              aria-label={`${actionText}: ${lesson.title}`}
            >
              {isCompleted || isPlacementExempt ? (
                <RotateCcwIcon size={14} aria-hidden="true" />
              ) : (
                <PlayIcon size={14} aria-hidden="true" />
              )}
              <span>{actionText}</span>
              <ArrowRightIcon
                size={14}
                aria-hidden="true"
                className="rtl:rotate-180"
              />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
