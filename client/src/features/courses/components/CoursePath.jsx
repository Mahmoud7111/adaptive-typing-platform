// Renders the ordered sequence of units and lessons for an enrolled course path.
import { useTranslation } from '../../../i18n/useTranslation.js';
import { LessonNode } from './LessonNode.jsx';
import { CheckIcon, LockIcon } from '../../../components/ui/Icons.jsx';

/**
 * Renders the full unit and lesson sequence for a course path.
 *
 * @param {object} props
 * @param {Array<object>} props.units Ordered array of unit path objects
 * @param {(lesson: object, unit: object) => void} props.onStartLesson Action handler when starting a lesson
 * @param {boolean} [props.disabled=false]
 */
export function CoursePath({ units = [], onStartLesson, disabled = false }) {
  const { t } = useTranslation();

  if (!units || units.length === 0) {
    return (
      <div className="rounded-card border border-border-subtle bg-surface p-8 text-center text-muted">
        <p>{t('courses.emptyCatalogDescription')}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {units.map((unit) => {
        const isUnitCompleted = unit.status === 'completed';
        const isUnitInProgress = unit.status === 'in-progress';
        const isUnitLocked = unit.status === 'locked';

        return (
          <section
            key={unit.id}
            aria-labelledby={`unit-heading-${unit.id}`}
            className={`rounded-card border p-6 sm:p-7 shadow-card [transition:translate_var(--motion-fast),_box-shadow_var(--motion-fast),_border-color_var(--motion-fast)] ${
              isUnitLocked
                ? 'border-border-subtle/60 bg-page/60'
                : isUnitInProgress
                  ? 'border-learning-accent/40 bg-surface'
                  : 'border-border-subtle bg-surface'
            }`}
          >
            {/* Unit Header matching LearningPath card rhythm */}
            <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3.5 min-w-0">
                <span
                  className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full font-bold text-xs ${
                    isUnitCompleted
                      ? 'bg-success-soft text-success-text border border-success-text/30'
                      : isUnitInProgress
                        ? 'bg-learning-accent text-learning-foreground shadow-xs'
                        : isUnitLocked
                          ? 'bg-disabled-bg text-disabled-text'
                          : 'bg-subtle text-ink border border-border-control'
                  }`}
                  aria-hidden="true"
                >
                  {isUnitCompleted ? (
                    <CheckIcon size={16} />
                  ) : isUnitLocked ? (
                    <LockIcon size={14} />
                  ) : (
                    unit.unitIndex
                  )}
                </span>
                <div className="min-w-0">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-muted uppercase tracking-wider">
                      {t('courses.unitsLabel')} {unit.unitIndex}
                    </span>
                    {isUnitCompleted && (
                      <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-bold text-success-text border border-success-text/30">
                        {t('courses.statusCompleted')}
                      </span>
                    )}
                    {isUnitInProgress && (
                      <span className="rounded-full bg-learning-accent text-learning-foreground px-2.5 py-0.5 text-[11px] font-bold">
                        {t('courses.inProgress')}
                      </span>
                    )}
                  </div>
                  <h3
                    id={`unit-heading-${unit.id}`}
                    className={`font-display rtl:font-arabic text-[20px] leading-[30px] font-bold ${
                      isUnitLocked ? 'text-muted' : 'text-ink'
                    }`}
                  >
                    {unit.title}
                  </h3>
                  {unit.description && (
                    <p className="mt-1 text-[14px] text-muted">
                      {unit.description}
                    </p>
                  )}
                </div>
              </div>

              {/* Progress Count */}
              <div className="shrink-0 text-xs font-semibold text-muted sm:pt-1">
                {unit.completedLessonsCount} / {unit.lessonCount || unit.lessons?.length || 0}{' '}
                {t('courses.lessonsCompletedLabel')}
              </div>
            </div>

            {/* Vertical Dashed Node Sequence matching LearningPath */}
            <div className="relative flex flex-col gap-5 sm:before:absolute sm:before:inset-y-9 sm:before:start-[40px] sm:before:border-s-2 sm:before:border-dashed sm:before:border-border-control">
              {(unit.lessons ?? []).map((lesson) => (
                <LessonNode
                  key={lesson.id}
                  lesson={lesson}
                  onStart={(targetLesson) => onStartLesson(targetLesson, unit)}
                  disabled={disabled || isUnitLocked}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
