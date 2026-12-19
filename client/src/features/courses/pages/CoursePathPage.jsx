/**
 * Course learning path page displaying ordered units, sculpted lesson nodes,
 * and the Figma "05 Course learning path" (node 4:6) 280px recommendation and
 * spaced-review rail.
 */
import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { useCoursePath } from '../hooks/useCoursePath.js';
import { CoursePath } from '../components/CoursePath.jsx';
import { Loading } from '../../../components/Loading.jsx';
import { ErrorMessage } from '../../../components/ErrorMessage.jsx';
import { ConfirmDialog } from '../../../components/ConfirmDialog.jsx';
import {
  ArrowLeftIcon,
  AlertCircleIcon,
} from '../../../components/ui/Icons.jsx';

/**
 * Page displaying the unit and lesson path for an enrolled course.
 *
 * @param {object} props Component properties.
 * @param {(lesson: object, context: object) => Promise<void>|void} props.onStartLesson Launch lesson callback.
 * @param {object} [props.activeSession] Currently running typing session configuration.
 * @param {() => Promise<void>|void} [props.onAbandonActiveSession] Abandon running session callback.
 * @returns {import('react').ReactElement} Course path screen.
 */
export function CoursePathPage({
  onStartLesson,
  activeSession,
  onAbandonActiveSession,
}) {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const {
    path,
    isFixture,
    isPending,
    isError,
    error,
    refetch,
    scenario,
    setScenario,
  } = useCoursePath(courseId);

  const [pendingLessonToStart, setPendingLessonToStart] = useState(null);
  const [startErrorFeedback, setStartErrorFeedback] = useState(null);

  const spotlightTarget = (() => {
    if (!path?.units) {
      return null;
    }
    for (const unit of path.units) {
      for (const lesson of unit.lessons ?? []) {
        if (lesson.isNextAction || lesson.status === 'in-progress') {
          return { lesson, unit };
        }
      }
    }
    for (const unit of path.units) {
      for (const lesson of unit.lessons ?? []) {
        if (lesson.status === 'available') {
          return { lesson, unit };
        }
      }
    }
    return null;
  })();

  const handleStartLesson = (lesson, unit) => {
    if (
      activeSession &&
      activeSession.courseId &&
      activeSession.courseId !== courseId
    ) {
      setPendingLessonToStart({ lesson, unit });
      return;
    }

    triggerLessonLaunch(lesson, unit);
  };

  const triggerLessonLaunch = (lesson, unit) => {
    if (scenario === 'start_error') {
      setStartErrorFeedback({
        title: t('courses.startFailedTitle'),
        message: t('courses.startFailedDesc'),
      });
      return;
    }

    setStartErrorFeedback(null);
    if (typeof onStartLesson === 'function') {
      onStartLesson(lesson, {
        courseId,
        courseVersionId: path?.courseVersionId,
        enrollmentId: path?.enrollmentId,
        unitId: unit?.id,
        lessonId: lesson.id,
      });
    }
  };

  const confirmSwitchCourse = async () => {
    if (typeof onAbandonActiveSession === 'function') {
      await onAbandonActiveSession();
    }
    const target = pendingLessonToStart;
    setPendingLessonToStart(null);
    if (target) {
      triggerLessonLaunch(target.lesson, target.unit);
    }
  };

  if (isPending) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <Loading message={t('courses.loadingPath')} size="lg" />
      </div>
    );
  }

  if (isError || !path) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <ErrorMessage
          title={t('courses.pathLoadError')}
          message={error?.message || t('courses.pathLoadError')}
          onRetry={refetch}
        />
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => navigate('/my-courses')}
            className="inline-flex items-center gap-2 rounded-control border border-border-subtle bg-surface px-5 py-2 text-sm font-semibold text-ink shadow-sm hover:bg-subtle"
          >
            <ArrowLeftIcon size={16} />
            <span>{t('courses.backToMyCourses')}</span>
          </button>
          <button
            type="button"
            onClick={() => setScenario('default')}
            className="rounded-control bg-learning-accent px-5 py-2 text-sm font-bold text-learning-foreground"
          >
            {t('courses.resetFilters')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tf-page-enter mx-auto max-w-[1152px] px-4 py-6 sm:px-6">
      {/* Top Navigation */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/my-courses')}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2.5 py-1 text-sm font-medium text-muted transition-colors hover:text-ink"
          >
            <ArrowLeftIcon size={16} aria-hidden="true" />
            <span>{t('courses.backToMyCourses')}</span>
          </button>
          <span className="text-border-subtle" aria-hidden="true">
            /
          </span>
          <button
            type="button"
            onClick={() => navigate(`/courses/${courseId}`)}
            className="inline-flex min-h-11 items-center px-1 text-sm font-medium text-muted hover:text-ink hover:underline"
          >
            {t('courses.backToCourseDetail')}
          </button>
        </div>
      </div>

      {/* Development Fixture Notice */}
      {isFixture && (
        <div
          role="note"
          className="mb-6 flex items-center justify-between rounded-card border border-warning-accent/40 bg-warning-soft/70 p-3.5 text-xs text-warning-text"
        >
          <span>{t('courses.fixtureNotice')}</span>
          <span className="rounded-control bg-warning-accent/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase">
            {t('courses.frontendOnlyTag')}
          </span>
        </div>
      )}

      {startErrorFeedback && (
        <div className="mb-6">
          <ErrorMessage
            title={startErrorFeedback.title}
            message={startErrorFeedback.message}
            onRetry={() => {
              setStartErrorFeedback(null);
              setScenario('default');
            }}
            retryLabel={t('common.close')}
          />
        </div>
      )}

      {path.prerequisiteWarning && (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-card border border-warning-accent/60 bg-warning-soft p-4 text-warning-text shadow-sm"
        >
          <div className="shrink-0 pt-0.5" aria-hidden="true">
            <AlertCircleIcon size={20} />
          </div>
          <div>
            <h4 className="font-display text-sm font-bold">
              {t('courses.prerequisitesTitle')}
            </h4>
            <p className="mt-1 text-xs leading-relaxed">
              {path.prerequisiteWarning}
            </p>
          </div>
        </div>
      )}

      {/* Compact Course Overview Header matching Figma 05 Course learning path */}
      <div className="tf-reveal mb-5 min-w-0">
        <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <h1
              dir="auto"
              className="font-display text-2xl font-bold break-words text-ink sm:text-[32px] sm:leading-[40px]"
            >
              {path.courseTitle}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
              <span>{t('courses.coursePathSubtitle')}</span>
              <span aria-hidden="true">·</span>
              <span
                dir="ltr"
                className="font-mono text-xs break-all text-muted [unicode-bidi:isolate]"
              >
                {path.courseVersionId}
              </span>
            </p>
          </div>

          <div className="w-full shrink-0 sm:w-56">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-muted">
                {path.completedLessonsCount} / {path.totalLessonsCount}{' '}
                {t('courses.lessonsCompletedLabel')}
              </span>
              <span className="font-bold text-learning-strong">
                {path.progressPercent}%
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-border-subtle"
              role="progressbar"
              aria-valuenow={path.progressPercent}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-label={`${path.courseTitle} progress: ${path.progressPercent}%`}
            >
              <div
                className="h-full bg-learning-accent transition-all duration-300"
                style={{ width: `${path.progressPercent}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Figma 05 Course learning path columns: main path + 280px recommendation/review rail */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,_1fr)_280px]">
        <div className="min-w-0">
          <CoursePath
            units={path.units}
            onStartLesson={(lesson, unit) => handleStartLesson(lesson, unit)}
          />

          <div className="mt-8 rounded-card border border-border-subtle bg-subtle/30 p-4 text-center text-xs text-muted">
            <span>{t('courses.finishedExerciseNotice')}</span>
          </div>
        </div>

        <aside className="flex min-w-0 flex-col gap-5">
          {spotlightTarget && (
            <section
              aria-labelledby="course-spotlight-title"
              className="rounded-card border border-border-subtle bg-selected-key-evidence p-5 sm:p-6"
            >
              <h2
                id="course-spotlight-title"
                className="font-display text-xl font-bold text-ink"
              >
                {spotlightTarget.lesson.title}
              </h2>

              {spotlightTarget.lesson.keysIntroduced?.length > 0 && (
                <div
                  className="mt-3 flex flex-wrap gap-2"
                  dir="ltr"
                  lang="en"
                >
                  {spotlightTarget.lesson.keysIntroduced.map((key) => (
                    <span
                      key={key}
                      className="inline-flex min-w-8 items-center justify-center rounded-full bg-learning-soft px-2.5 py-1 text-sm font-bold text-learning-strong"
                    >
                      {key.toLowerCase()}
                    </span>
                  ))}
                </div>
              )}

              {spotlightTarget.lesson.reason && (
                <p className="mt-3 text-sm leading-relaxed text-muted">
                  {spotlightTarget.lesson.reason}
                </p>
              )}

              <button
                type="button"
                onClick={() =>
                  handleStartLesson(
                    spotlightTarget.lesson,
                    spotlightTarget.unit,
                  )
                }
                className="tf-btn-shine tf-pressable mt-4 flex min-h-12 w-full cursor-pointer items-center justify-center rounded-control bg-action-primary px-4 text-base font-bold text-action-foreground hover:bg-action-hover"
              >
                {t('courses.continueAction') || t('courses.startLesson')}
              </button>
            </section>
          )}

          <section
            aria-labelledby="course-review-rail-title"
            className="rounded-card border border-border-subtle bg-surface p-5 sm:p-6"
          >
            <h2
              id="course-review-rail-title"
              className="mb-3 font-display text-xl font-bold text-learning-strong"
            >
              {t('nav.review')}
            </h2>

            <div className="mb-3 flex items-center gap-3">
              <div
                className="relative h-[42px] w-[61px] shrink-0"
                aria-hidden="true"
              >
                <img
                  src="/brand/figma/ffb75ee673afa2ed.svg"
                  alt=""
                  width="61"
                  height="42"
                  decoding="async"
                />
                <img
                  src="/brand/figma/751ee5152e85fb0c.svg"
                  alt=""
                  width="13"
                  height="15"
                  decoding="async"
                  className="absolute top-[8px] left-[24px]"
                />
              </div>
              <span className="text-base font-bold text-ink">
                {t('courses.reviewLabel')}
              </span>
            </div>

            <p className="mb-4 text-sm leading-relaxed text-muted">
              {t('landing.review')}
            </p>

            <button
              type="button"
              onClick={() => navigate('/review')}
              className="tf-pressable flex min-h-12 w-full cursor-pointer items-center justify-center rounded-control border border-border-control bg-surface px-4 text-sm font-bold text-ink hover:border-learning-accent hover:bg-subtle"
            >
              {t('nav.review')}
            </button>
          </section>
        </aside>
      </div>

      <ConfirmDialog
        isOpen={Boolean(pendingLessonToStart)}
        title={t('courses.activeSessionRunningTitle')}
        message={t('courses.activeSessionRunningDesc')}
        confirmLabel={t('courses.abandonAndStart')}
        cancelLabel={t('common.cancel')}
        isDestructive={true}
        onConfirm={confirmSwitchCourse}
        onCancel={() => setPendingLessonToStart(null)}
      />
    </div>
  );
}
