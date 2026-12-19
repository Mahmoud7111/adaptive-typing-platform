/**
 * Renders the ordered sequence of units and lessons for an enrolled course path,
 * implementing the Figma "05 Course learning path" (node 4:6) deep-blue chapter
 * header banner (with flag & dashed route artwork) and map-sand contour terrain.
 */
import { useTranslation } from '../../../i18n/useTranslation.js';
import { LessonNode } from './LessonNode.jsx';
import { CheckIcon, LockIcon } from '../../../components/ui/Icons.jsx';

/**
 * Renders the full unit and lesson sequence for a course path.
 *
 * @param {object} props Component properties.
 * @param {Array<object>} props.units Ordered array of unit path objects.
 * @param {(lesson: object, unit: object) => void} props.onStartLesson Action handler when starting a lesson.
 * @param {boolean} [props.disabled=false] Whether lesson actions are disabled.
 * @returns {import('react').ReactElement} Course unit list.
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
            className="flex flex-col gap-3"
          >
            {/* Deep-blue chapter header matching Figma node 7:214 */}
            <div
              className={`relative overflow-hidden rounded-card p-5 sm:p-6 ${
                isUnitLocked
                  ? 'border border-border-subtle bg-surface text-ink'
                  : 'bg-[#244681] text-[#F5F3F0]'
              }`}
            >
              <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-3.5">
                  <span
                    className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      isUnitCompleted
                        ? 'border border-success-text/30 bg-success-soft text-success-text'
                        : isUnitLocked
                          ? 'bg-disabled-bg text-disabled-text'
                          : 'bg-white/15 text-[#F5F3F0]'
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
                      <span
                        className={`font-mono text-xs font-medium tracking-wider uppercase ${
                          isUnitLocked ? 'text-muted' : 'text-[#F5F3F0]/90'
                        }`}
                      >
                        {t('courses.unitsLabel')} {unit.unitIndex}
                      </span>
                      {isUnitCompleted && (
                        <span className="rounded-full border border-success-text/30 bg-success-soft px-2.5 py-0.5 text-[11px] font-bold text-success-text">
                          {t('courses.statusCompleted')}
                        </span>
                      )}
                      {isUnitInProgress && (
                        <span className="rounded-full bg-learning-accent px-2.5 py-0.5 text-[11px] font-bold text-learning-foreground">
                          {t('courses.inProgress')}
                        </span>
                      )}
                    </div>

                    <h3
                      id={`unit-heading-${unit.id}`}
                      className={`font-display text-xl font-bold leading-snug sm:text-2xl rtl:font-arabic ${
                        isUnitLocked ? 'text-muted' : 'text-[#F5F3F0]'
                      }`}
                    >
                      {unit.title}
                    </h3>

                    {!isUnitLocked && (
                      <span
                        aria-hidden="true"
                        className="mt-2 block h-1 w-11 rounded-xs bg-[#FF8D43]"
                      />
                    )}

                    {unit.description && (
                      <p
                        className={`mt-2 max-w-xl text-sm ${
                          isUnitLocked ? 'text-muted' : 'text-[#F5F3F0]/85'
                        }`}
                      >
                        {unit.description}
                      </p>
                    )}
                  </div>
                </div>

                <div
                  className={`shrink-0 text-xs font-semibold sm:pt-1 ${
                    isUnitLocked ? 'text-muted' : 'text-[#F5F3F0]/90'
                  }`}
                >
                  {unit.completedLessonsCount} /{' '}
                  {unit.lessonCount || unit.lessons?.length || 0}{' '}
                  {t('courses.lessonsCompletedLabel')}
                </div>
              </div>

              {!isUnitLocked && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute end-5 bottom-2 hidden items-end gap-3 lg:flex"
                >
                  <img
                    src="/brand/figma/f87c779296fbe599.svg"
                    alt=""
                    width="46"
                    height="54"
                    decoding="async"
                  />
                  <img
                    src="/brand/figma/68aa8013299cbcae.svg"
                    alt=""
                    width="168"
                    height="66"
                    decoding="async"
                  />
                </div>
              )}
            </div>

            {/* Map-sand contour terrain holding the sculpted lesson sequence (Figma node 7:217) */}
            <div
              className={`tf-course-terrain relative overflow-hidden rounded-[4px] border p-4 sm:p-6 ${
                isUnitLocked
                  ? 'border-border-subtle/60 bg-page/60'
                  : 'border-border-subtle bg-map-sand'
              }`}
            >
              {!isUnitLocked && (
                <img
                  src="/brand/figma/ab6a3bd29a3d552c.svg"
                  alt=""
                  width="848"
                  height="472"
                  decoding="async"
                  aria-hidden="true"
                  className="tf-course-terrain__art pointer-events-none absolute inset-0 h-full w-full object-cover"
                />
              )}

              <div className="relative z-10 flex flex-col gap-5">
                {(unit.lessons ?? []).map((lesson, idx) => {
                  const staggerClasses = [
                    'md:ms-4',
                    'md:ms-14',
                    'md:ms-24',
                    'md:ms-14',
                    'md:ms-4',
                    'md:ms-12',
                  ];
                  const staggerClass = staggerClasses[idx % staggerClasses.length];
                  return (
                    <div key={lesson.id} className={staggerClass}>
                      <LessonNode
                        lesson={lesson}
                        onStart={(targetLesson) =>
                          onStartLesson(targetLesson, unit)
                        }
                        disabled={disabled || isUnitLocked}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
