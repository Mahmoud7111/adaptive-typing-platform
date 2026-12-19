import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from '../../../i18n/useTranslation.js';
import { useCourses, useMyCourses, useEnrollCourse } from '../hooks/useCourses.js';
import { CourseCard } from '../components/CourseCard.jsx';
import { CourseFilters } from '../components/CourseFilters.jsx';
import { Loading } from '../../../components/Loading.jsx';
import { EmptyState } from '../../../components/EmptyState.jsx';
import { ErrorMessage } from '../../../components/ErrorMessage.jsx';
import { KeyboardIcon } from '../../../components/ui/Icons.jsx';

/**
 * CourseLibraryPage: Searchable, filterable catalog of published typing courses.
 * SYS-57: Searchable published course library with objectives/prerequisites/path previews.
 */
export function CourseLibraryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [level, setLevel] = useState('all');
  const [topic, setTopic] = useState('all');
  const [status, setStatus] = useState('all');
  const [enrollFeedback, setEnrollFeedback] = useState(null);

  const {
    data: catalogData,
    isPending: isCatalogPending,
    isError: isCatalogError,
    error: catalogError,
    refetch: refetchCatalog,
  } = useCourses({ search, level, topic, status });

  const { data: myCoursesData } = useMyCourses();
  const enrollMutation = useEnrollCourse();

  const courses = catalogData?.courses || [];
  const enrollments = myCoursesData?.enrollments || [];

  const handleResetFilters = () => {
    setSearch('');
    setLevel('all');
    setTopic('all');
    setStatus('all');
  };


  const handleEnroll = async (courseId) => {
    setEnrollFeedback(null);
    try {
      await enrollMutation.mutateAsync(courseId);
      setEnrollFeedback({
        type: 'success',
        message: t('courses.enrollSuccess'),
      });
    } catch (err) {
      setEnrollFeedback({
        type: 'error',
        message: err.message || t('courses.enrollError'),
      });
    }
  };

  const handleResume = (resumeLink) => {
    if (typeof resumeLink === 'string' && resumeLink.length > 0) {
      navigate(resumeLink);
    }
  };

  const handleViewDetails = (courseId) => {
    navigate(`/courses/${courseId}`);
  };

  return (
    <div className="tf-page-enter mx-auto max-w-6xl px-4 py-6 sm:px-6">
      {/* Figma Explore Courses Split Hero Banner */}
      <section className="tf-reveal mb-7 overflow-hidden rounded-[20px] border border-border-subtle bg-surface shadow-card">
        <div className="grid grid-cols-1 items-center gap-6 p-5 sm:p-8 lg:grid-cols-[1.25fr_0.95fr]">
          <div className="min-w-0">
            <h1 className="font-display text-[32px] font-bold leading-[42px] tracking-tight text-ink max-md:text-[24px] max-md:leading-[32px]">
              {t('courses.catalogTitle')}
            </h1>
            <p className="mt-2 max-w-xl text-base leading-relaxed text-muted">
              {t('courses.catalogSubtitle')}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigate('/my-courses')}
                className="tf-pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-action-primary px-5 py-2 text-sm font-bold text-action-foreground shadow-sm transition-colors hover:bg-action-hover"
              >
                <span>{t('courses.myCoursesAction')}</span>
                {enrollments.length > 0 && (
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold text-action-foreground">
                    {enrollments.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="relative hidden overflow-hidden rounded-[16px] border border-border-subtle/70 bg-terrace-sand p-4 lg:flex lg:items-center lg:justify-center">
            <img
              src="/brand/figma/ab6a3bd29a3d552c.svg"
              alt=""
              width="320"
              height="160"
              aria-hidden="true"
              className="h-40 w-full object-contain"
            />
          </div>
        </div>
      </section>


      {/* Enrollment Result Feedback Alert */}
      {enrollFeedback && (
        <div className="mb-6">
          {enrollFeedback.type === 'success' ? (
            <div
              role="status"
              className="flex items-center justify-between rounded-card border border-learning-accent/40 bg-learning-soft p-4 text-sm font-semibold text-learning-strong"
            >
              <span>{enrollFeedback.message}</span>
              <button
                type="button"
                onClick={() => setEnrollFeedback(null)}
                className="underline text-xs"
              >
                {t('common.close')}
              </button>
            </div>
          ) : (
            <ErrorMessage
              message={enrollFeedback.message}
              onRetry={() => setEnrollFeedback(null)}
              retryLabel={t('common.close')}
            />
          )}
        </div>
      )}

      {/* Filter and Search Bar */}
      <CourseFilters
        search={search}
        onSearchChange={setSearch}
        level={level}
        onLevelChange={setLevel}
        topic={topic}
        onTopicChange={setTopic}
        status={status}
        onStatusChange={setStatus}
        onReset={handleResetFilters}
      />

      {/* Main Content States */}
      {isCatalogPending ? (
        <div className="py-16">
          <Loading message={t('courses.loadingCatalog')} size="lg" />
        </div>
      ) : isCatalogError ? (
        <div className="py-8">
          <ErrorMessage
            title={t('common.error')}
            message={catalogError?.message || t('courses.catalogLoadError')}
            onRetry={refetchCatalog}
          />
        </div>
      ) : courses.length === 0 ? (
        <div className="py-12">
          {search || level !== 'all' || topic !== 'all' || status !== 'all' ? (
            <EmptyState
              icon={KeyboardIcon}
              title={t('courses.noMatchTitle')}
              description={t('courses.noMatchDescription')}
              actionLabel={t('courses.resetFilters')}
              onAction={handleResetFilters}
            />
          ) : (
            <EmptyState
              icon={KeyboardIcon}
              title={t('courses.emptyCatalogTitle')}
              description={t('courses.emptyCatalogDescription')}
              actionLabel={t('common.retry')}
              onAction={refetchCatalog}
            />
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course, idx) => {
            const enrollment =
              enrollments.find((e) => e.courseVersionId === course.versionId) ??
              enrollments.find((e) => e.courseId === course.id);
            return (
              <div
                key={course.id}
                className="tf-stagger-item h-full"
                style={{ '--tf-stagger-index': Math.min(idx, 8) }}
              >
                <CourseCard
                  course={course}
                  enrollment={enrollment}
                  onViewDetails={handleViewDetails}
                  onEnroll={handleEnroll}
                  onResume={handleResume}
                  isEnrolling={
                    enrollMutation.isPending &&
                    enrollMutation.variables === course.id
                  }
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default CourseLibraryPage;
