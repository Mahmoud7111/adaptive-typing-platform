/**
 * Admin Course Preview Page (SYS-58, SYS-62, SYS-63).
 * Simulates Novice and Experienced learner paths using the live draft's unit/lesson DAG,
 * highlights validation errors/cycles, and strictly prevents real rewards or session allocation.
 */
import { useState, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useTranslation } from '../../../../i18n/useTranslation.js';
import { useAdminCourse } from '../hooks/useAdminCourses.js';
import { CoursePath } from '../../../courses/components/CoursePath.jsx';
import { Loading } from '../../../../components/Loading.jsx';
import { ErrorMessage } from '../../../../components/ErrorMessage.jsx';
import { validateCourseGraph } from '@typeflow/shared';
import {
  AlertCircleIcon,
  CheckIcon,
  ShieldIcon,
  PlayIcon,
} from '../../../../components/ui/Icons.jsx';

/**
 * Pure transformer that projects an authored course draft into a simulated
 * Novice or Experienced student path without mutating real enrollments or rewards.
 */
function buildPreviewUnits(course, mode) {
  const units = Array.isArray(course?.units) ? course.units : [];
  let nextActionAssigned = false;

  return units.map((unit, uIdx) => {
    const rawLessons = Array.isArray(unit.lessons) ? unit.lessons : [];
    let completedCount = 0;

    const mappedLessons = rawLessons.map((lesson, lIdx) => {
      const prereqs = Array.isArray(lesson.prerequisites) ? lesson.prerequisites : [];
      let status = 'locked';
      let reason = 'Complete prerequisite lessons first';
      let isNextAction = false;

      if (mode === 'novice') {
        if (prereqs.length === 0 && uIdx === 0 && lIdx === 0) {
          status = 'available';
          reason = 'First lesson ready for a new learner';
          if (!nextActionAssigned) {
            isNextAction = true;
            nextActionAssigned = true;
          }
        } else if (prereqs.length === 0 && uIdx === 0) {
          status = 'available';
          reason = 'No prerequisites required';
        }
      } else {
        // Experienced preview: Unit 1 verified via placement/completion, Unit 2 active
        if (uIdx === 0) {
          status = lIdx === 0 ? 'placement-exempt' : 'completed';
          reason =
            lIdx === 0
              ? 'Exempt by placement diagnostic (no unearned XP)'
              : 'Completed in previous practice';
          completedCount += 1;
        } else if (uIdx === 1 && lIdx === 0) {
          status = 'in-progress';
          reason = 'Recommended next lesson on path';
          if (!nextActionAssigned) {
            isNextAction = true;
            nextActionAssigned = true;
          }
        } else if (prereqs.length === 0) {
          status = 'available';
          reason = 'Ready to start';
        }
      }

      return {
        id: lesson.id,
        lessonIndex: lesson.lessonIndex || lIdx + 1,
        title: lesson.title || `Lesson ${lIdx + 1}`,
        type: lesson.type || 'lesson',
        status,
        reason,
        keysIntroduced: Array.isArray(lesson.keysIntroduced) ? lesson.keysIntroduced : [],
        completionCriteria: lesson.completionCriteria,
        isNextAction,
      };
    });

    let unitStatus = 'locked';
    if (rawLessons.length > 0) {
      if (completedCount === rawLessons.length) {
        unitStatus = 'completed';
      } else if (mappedLessons.some((l) => l.status === 'in-progress' || l.status === 'available')) {
        unitStatus = mode === 'experienced' && uIdx === 1 ? 'in-progress' : 'available';
      }
    }

    return {
      id: unit.id,
      unitIndex: unit.unitIndex || uIdx + 1,
      title: unit.title || `Unit ${uIdx + 1}`,
      description: unit.description || '',
      status: unitStatus,
      lessonCount: mappedLessons.length,
      completedLessonsCount: completedCount,
      lessons: mappedLessons,
    };
  });
}

export function CoursePreviewPage() {
  const { courseId } = useParams();
  const { t, isRTL } = useTranslation();
  const [previewMode, setPreviewMode] = useState('novice');
  const [simulatedLaunch, setSimulatedLaunch] = useState(null);

  const { data, isPending, isError, error, refetch } = useAdminCourse(courseId);
  const course = data?.course;

  const validation = useMemo(() => {
    if (!course) return { valid: true, issues: [] };
    return validateCourseGraph(course);
  }, [course]);

  const previewUnits = useMemo(() => {
    if (!course) return [];
    return buildPreviewUnits(course, previewMode);
  }, [course, previewMode]);

  if (isPending) {
    return <Loading message={t('adminCourses.loadingCourse') || 'Loading course preview…'} />;
  }

  if (isError) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <ErrorMessage error={error} onRetry={refetch} />
      </div>
    );
  }

  if (!course) {
    return null;
  }

  return (
    <div className="mx-auto my-0 max-w-270 pb-12">
      {/* Strict Preview Isolation Notice (SYS-63) */}
      <aside
        role="note"
        className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-card border border-learning-accent/40 bg-learning-soft/50 px-4 py-3 text-[13px] text-ink"
      >
        <div className="flex items-center gap-2.5">
          <ShieldIcon size={18} className="shrink-0 text-learning-strong" aria-hidden="true" />
          <span>
            <strong>{t('adminCourses.previewModeTitle') || 'Author Preview Mode (SYS-63)'}:</strong>{' '}
            {t('adminCourses.previewNoRewardsNotice') ||
              'Preview simulations never allocate real typing assignments, modify mastery profiles, or issue XP/rewards.'}
          </span>
        </div>
        <span className="rounded bg-surface px-2.5 py-0.5 font-mono text-[11px] font-bold text-learning-strong shadow-xs">
          {course.versionLabel || 'v1.0.0-draft'}
        </span>
      </aside>

      {/* Header & Preview Controls */}
      <div className="mb-6 flex min-w-0 flex-col items-start justify-between gap-4 border-b border-border-subtle pb-5 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <Link
            to={`/admin/courses/${encodeURIComponent(course.id)}/edit`}
            className="mb-2 inline-flex items-center gap-1 text-[13px] font-bold text-muted transition-colors hover:text-ink"
          >
            <span className={isRTL ? 'rotate-180' : ''}>←</span>
            <span>{t('adminCourses.backToEditor') || 'Back to Course Editor'}</span>
          </Link>
          <h1
            dir="auto"
            className="font-display text-[22px] sm:text-[24px] font-extrabold tracking-tight text-ink break-words"
          >
            {t('adminCourses.previewHeading') || 'Course Path Preview'}: {course.title}
          </h1>
        </div>

        {/* Novice vs Experienced Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2 rounded-control border border-border-subtle bg-surface p-1 shadow-xs">
          <button
            type="button"
            onClick={() => {
              setPreviewMode('novice');
              setSimulatedLaunch(null);
            }}
            className={`min-h-9 rounded-control px-3.5 text-[13px] font-bold transition-colors ${
              previewMode === 'novice'
                ? 'bg-action-primary text-action-foreground shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            {t('adminCourses.previewNovice') || 'Novice Learner View'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPreviewMode('experienced');
              setSimulatedLaunch(null);
            }}
            className={`min-h-9 rounded-control px-3.5 text-[13px] font-bold transition-colors ${
              previewMode === 'experienced'
                ? 'bg-action-primary text-action-foreground shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            {t('adminCourses.previewExperienced') || 'Experienced Learner View'}
          </button>
        </div>
      </div>

      {/* Validation Diagnostics Panel */}
      <section aria-label="Course validation diagnostics" className="mb-6">
        {validation.valid && validation.issues.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-card border border-success-text/20 bg-success-soft px-4 py-3 text-[14px] font-semibold text-success-text">
            <CheckIcon size={18} aria-hidden="true" />
            <span>
              {t('adminCourses.validationPassed') ||
                'All graph, prerequisite DAG, and completion policy checks passed.'}
            </span>
          </div>
        ) : (
          <div
            role="alert"
            className={`rounded-card border p-4 ${
              validation.valid
                ? 'border-warning-border bg-warning-soft/40 text-ink'
                : 'border-error-border bg-error-soft/40 text-error-text'
            }`}
          >
            <div className="mb-2 flex items-center gap-2 font-bold">
              <AlertCircleIcon size={18} aria-hidden="true" />
              <span>
                {validation.valid
                  ? t('adminCourses.validationWarnings') || 'Validation Warnings Detected'
                  : t('adminCourses.validationFailed') ||
                    'Blocking Validation Errors Detected (Publication Blocked)'}
              </span>
            </div>
            <ul className="list-disc space-y-1 ps-6 text-[13px]">
              {validation.issues.map((issue, idx) => (
                <li key={`${issue.code}-${idx}`}>
                  <span className="font-mono font-bold">[{issue.code}]</span>{' '}
                  {issue.nodeId && (
                    <span className="rounded bg-surface/80 px-1.5 py-0.5 font-mono text-[11px]">
                      Node: {issue.nodeId}
                    </span>
                  )}{' '}
                  {issue.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Simulated Lesson Launch Banner */}
      {simulatedLaunch && (
        <div
          role="status"
          className="mb-6 flex items-center justify-between gap-4 rounded-card border border-action-primary bg-action-soft p-4 text-[14px] text-ink"
        >
          <div className="flex items-center gap-2.5">
            <PlayIcon size={18} className="shrink-0 text-action-primary" aria-hidden="true" />
            <div>
              <p className="font-bold">
                {t('adminCourses.previewSimulatedLaunchTitle') || 'Preview Lesson Exercise Simulated'}
              </p>
              <p className="text-[13px] text-muted">
                {simulatedLaunch.title} ({simulatedLaunch.type}) — Target Keys:{' '}
                <span className="font-mono font-semibold text-ink">
                  {simulatedLaunch.keysIntroduced?.join(', ') || 'None'}
                </span>
                . No real XP or session records were created.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSimulatedLaunch(null)}
            className="rounded-control border border-border-control bg-surface px-3 py-1 text-[12px] font-bold text-ink hover:bg-subtle"
          >
            {t('common.dismiss') || 'Dismiss'}
          </button>
        </div>
      )}

      {/* Reused Student Course Path Component */}
      <CoursePath
        units={previewUnits}
        onStartLesson={(lesson) => setSimulatedLaunch(lesson)}
      />
    </div>
  );
}
