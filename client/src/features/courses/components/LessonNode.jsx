// Interactive and accessible lesson node representing progression status on a course path.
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
 * Supported statuses:
 * - 'completed': Lesson passed server replay criteria
 * - 'in-progress': Active current lesson on the learning path
 * - 'available': Prerequisites met and ready to start
 * - 'locked': Prerequisites not yet satisfied
 * - 'placement-exempt': Validated competence from diagnostic placement (distinct from completed/mastered)
 *
 * @param {object} props
 * @param {object} props.lesson Lesson node data
 * @param {string} props.lesson.id Lesson identifier
 * @param {number} props.lesson.lessonIndex Ordinal lesson position
 * @param {string} props.lesson.title Lesson title
 * @param {'lesson'|'practice'|'checkpoint'|'review'} props.lesson.type
 * @param {'locked'|'available'|'in-progress'|'completed'|'placement-exempt'} props.lesson.status
 * @param {string} [props.lesson.reason] Accessible reason text explaining status
 * @param {Array<string>} [props.lesson.keysIntroduced] Target keyboard keys
 * @param {object} [props.lesson.completionCriteria] Criteria targets (accuracy, WPM)
 * @param {boolean} [props.lesson.isNextAction] Flag indicating server-selected recommended action
 * @param {(lesson: object) => void} props.onStart Callback when start/resume/review action is triggered
 * @param {boolean} [props.disabled=false] External lock or busy override
 */
export function LessonNode({ lesson, onStart, disabled = false }) {
  const { t } = useTranslation();

  const isCompleted = lesson.status === 'completed';
  const isInProgress = lesson.status === 'in-progress';
  const isAvailable = lesson.status === 'available';
  const isLocked = lesson.status === 'locked';
  const isPlacementExempt = lesson.status === 'placement-exempt';
  const isNext = Boolean(lesson.isNextAction);

  // Status-specific badges and descriptions
  const statusBadge = (() => {
    if (isCompleted) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-bold text-success-text border border-success-text/20">
          <CheckIcon size={12} aria-hidden="true" />
          <span>{t('courses.nodeCompleted')}</span>
        </span>
      );
    }
    if (isInProgress) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-learning-accent text-learning-foreground px-2.5 py-0.5 text-xs font-bold shadow-sm">
          <PlayIcon size={12} aria-hidden="true" />
          <span>{t('courses.nodeInProgress')}</span>
        </span>
      );
    }
    if (isPlacementExempt) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-terrace-blue text-learning-strong px-2.5 py-0.5 text-xs font-bold border border-learning-accent/30">
          <ShieldIcon size={12} aria-hidden="true" />
          <span>{t('courses.nodePlacementExempt')}</span>
        </span>
      );
    }
    if (isAvailable) {
      return (
        <span className="inline-flex items-center rounded-full bg-learning-soft text-learning-strong px-2.5 py-0.5 text-xs font-semibold border border-learning-accent/30">
          <span>{t('courses.nodeAvailable')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-subtle text-muted px-2.5 py-0.5 text-xs font-medium border border-border-subtle">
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
    if (isInProgress) return t('courses.resumeLesson');
    if (isCompleted) return t('courses.reviewLesson');
    if (isPlacementExempt) return t('courses.reviewLesson');
    return t('courses.startLesson');
  })();

  const handleAction = () => {
    if (isLocked || disabled) return;
    onStart(lesson);
  };

  const isActiveNode = isNext || isInProgress;

  return (
    <div className="relative flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-5">
      {/* Sculpted Keycap Node matching LearningPath */}
      <button
        type="button"
        disabled={isLocked || disabled}
        onClick={handleAction}
        aria-label={`${lesson.title}: ${actionText}`}
        className={[
          'relative z-10 flex h-[72px] w-[82px] shrink-0 items-center justify-center rounded-[7px] border-2 border-b-4 font-bold transition-colors',
          isActiveNode
            ? 'border-learning-lip bg-learning-accent text-learning-foreground shadow-node'
            : isCompleted
              ? 'border-success-accent bg-success-soft text-success-text'
              : isPlacementExempt
                ? 'border-learning-accent bg-terrace-blue text-learning-strong'
                : isLocked
                  ? 'border-border-control bg-disabled-bg text-disabled-text'
                  : 'border-border-control bg-surface text-ink hover:border-learning-accent',
          isLocked || disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        ].join(' ')}
      >
        {isCompleted ? (
          <CheckIcon size={24} />
        ) : isPlacementExempt ? (
          <ShieldIcon size={22} />
        ) : isLocked ? (
          <LockIcon size={20} />
        ) : isActiveNode ? (
          <PlayIcon size={26} />
        ) : (
          <span className="font-mono text-base font-bold">
            {lesson.lessonIndex}
          </span>
        )}
      </button>

      {/* Lesson Info & Action Card */}
      <div
        className={`flex min-w-0 flex-1 w-full flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-card border p-4 transition-colors ${
          isNext
            ? 'border-learning-accent bg-surface ring-1 ring-learning-accent/20 shadow-card'
            : isLocked
              ? 'border-border-subtle/60 bg-subtle/40'
              : isPlacementExempt
                ? 'border-learning-accent/30 bg-surface'
                : 'border-border-subtle bg-surface hover:border-learning-accent/50'
        }`}
      >
        {/* Content body */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="font-mono text-xs text-muted">
              #{lesson.lessonIndex}
            </span>
            <span className="rounded bg-page px-2 py-0.5 font-mono text-[11px] font-semibold text-muted uppercase tracking-wider border border-border-subtle">
              {typeLabels[lesson.type] || lesson.type}
            </span>
            {statusBadge}
            {isNext && (
              <span className="rounded-full bg-learning-soft px-2 py-0.5 text-[11px] font-bold text-learning-strong border border-learning-accent/30">
                ⭐ {t('courses.recommendedNextAction')}
              </span>
            )}
          </div>

          <h4
            dir="auto"
            className={`font-display text-[15px] font-bold break-words leading-snug ${
              isNext
                ? 'text-learning-strong'
                : isLocked
                  ? 'text-muted'
                  : 'text-ink'
            }`}
          >
            {lesson.title}
          </h4>

          {/* Accessible Reason text */}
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

          {/* Target Keys Chips & Criteria (LTR isolated inside Arabic shell) */}
          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-muted">
            {lesson.keysIntroduced?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] font-medium text-muted">
                  {t('courses.keysFocus')}:
                </span>
                <span dir="ltr" className="flex flex-wrap gap-1 [unicode-bidi:isolate]">
                  {lesson.keysIntroduced.map((key) => (
                    <kbd
                      key={key}
                      className="inline-block rounded bg-page px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink border border-border-subtle shadow-xs"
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
                    <span dir="ltr" className="font-mono font-semibold text-ink [unicode-bidi:isolate]">
                      {lesson.completionCriteria.minAccuracy}%
                    </span>{' '}
                    <span>{t('courses.minAccuracy')}</span>
                  </span>
                )}
                {lesson.completionCriteria.targetWpm && (
                  <span className="inline-flex items-center gap-1">
                    <span dir="ltr" className="font-mono font-semibold text-ink [unicode-bidi:isolate]">
                      {lesson.completionCriteria.targetWpm} WPM
                    </span>{' '}
                    <span>{t('courses.targetWpm')}</span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right / Action Button */}
        <div className="w-full sm:w-auto shrink-0 pt-2 sm:pt-0 self-end sm:self-center">
          {isLocked ? (
            <button
              type="button"
              disabled
              className="w-full sm:w-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-border-subtle bg-subtle px-4 py-2 text-xs font-bold text-disabled-text cursor-not-allowed"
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
              className={`w-full sm:w-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-xs font-bold transition-colors ${
                isNext
                  ? 'bg-action-primary text-action-foreground shadow-primary hover:bg-action-hover'
                  : isCompleted || isPlacementExempt
                    ? 'border border-border-subtle bg-surface text-ink hover:bg-subtle'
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
              <ArrowRightIcon size={14} aria-hidden="true" className="rtl:rotate-180" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
