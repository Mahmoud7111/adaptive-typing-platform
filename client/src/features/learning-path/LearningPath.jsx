import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PlayIcon, CheckIcon, LockIcon, ArrowRightIcon } from '../../components/ui/Icons.jsx';
import { useTranslation } from '../../i18n/useTranslation.js';
import { KeyboardGuide } from '../typing/components/KeyboardGuide.jsx';
import { useLearningPath } from './useLearningPath.js';
import { useMyCourses } from '../courses/hooks/useCourses.js';
import { useCoursePath } from '../courses/hooks/useCoursePath.js';
import { CoursePath } from '../courses/components/CoursePath.jsx';
import { Loading } from '../../components/Loading.jsx';

function EnrolledCoursePathSection({ onStartExercise }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { data: myCoursesData, isPending: isMyCoursesPending } = useMyCourses();
  const enrollments = myCoursesData?.enrollments ?? [];

  const [selectedCourseId, setSelectedCourseId] = useState(null);

  const activeCourseId =
    selectedCourseId || enrollments[0]?.courseId || 'c-foundations-01';
  const { path, isPending: isPathPending } = useCoursePath(activeCourseId);

  if (isMyCoursesPending) {
    return <Loading message={t('learningPath.loadingCourses') || 'Loading enrolled course paths…'} size="md" />;
  }

  if (enrollments.length === 0) {
    return (
      <div className="rounded-card border border-border-subtle bg-surface p-6 sm:p-8 text-center shadow-card">
        <h3 className="font-display text-lg font-bold mb-2 text-ink">
          {t('courses.emptyMyCoursesTitle') || 'No Enrolled Courses'}
        </h3>
        <p className="text-muted text-sm mb-6 max-w-md mx-auto">
          {t('courses.emptyMyCoursesDescription') ||
            'Enroll in structured curricula to follow dedicated unit and lesson paths alongside your global typing progress.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/courses')}
          className="tf-btn-shine tf-pressable rounded-full bg-action-primary text-action-foreground font-bold px-6 py-2.5 shadow-primary hover:bg-action-hover"
        >
          {t('courses.browseCatalogAction') || 'Browse Course Library'}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Course Selector Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-border-subtle rounded-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted uppercase tracking-wider">
            {t('learningPath.courseLabel') || 'Course'}:
          </span>
          {enrollments.map((enr) => (
            <button
              key={enr.id}
              type="button"
              onClick={() => setSelectedCourseId(enr.courseId)}
              className={`tf-pressable rounded-full px-4 py-1.5 text-xs font-bold transition-all break-words ${
                activeCourseId === enr.courseId
                  ? 'bg-learning-accent text-learning-foreground shadow-xs'
                  : 'bg-subtle text-ink hover:bg-surface border border-border-subtle'
              }`}
            >
              <span dir="auto">
                {enr.courseId === 'c-foundations-01'
                  ? 'Touch Typing Foundations'
                  : enr.courseId === 'c-speed-02'
                    ? 'Speed & Fluency'
                    : enr.courseId}
              </span>{' '}
              <span dir="ltr" className="font-mono [unicode-bidi:isolate]">
                ({enr.progressPercent}%)
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => navigate(`/courses/${activeCourseId}/path`)}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-learning-strong hover:underline"
        >
          <span>{t('learningPath.openDedicatedPath') || 'Open Dedicated Course Path Page'}</span>
          <ArrowRightIcon size={14} className="rtl:rotate-180" />
        </button>
      </div>

      {isPathPending ? (
        <Loading message={t('courses.loadingPath') || 'Loading course path…'} size="md" />
      ) : (
        <CoursePath
          units={path?.units ?? []}
          onStartLesson={(lesson, unit) => {
            if (typeof onStartExercise === 'function') {
              onStartExercise(lesson, {
                courseId: activeCourseId,
                lessonId: lesson.id,
                unitId: unit?.id,
              });
            }
          }}
        />
      )}
    </div>
  );
}

export function LearningPath({ onStartExercise }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState('path'); // 'path' | 'map' | 'courses'
  const [selectedKey, setSelectedKey] = useState('f');

  const pathQuery = useLearningPath();
  const data = pathQuery.data;
  if (pathQuery.isPending) return (
    <p
      className="mx-auto max-w-3xl rounded-card border border-border-subtle bg-surface p-6 text-muted shadow-card"
      role="status"
    >
      {t('learningPath.loading')}
    </p>
  );
  if (pathQuery.isError) return (
    <section className="mx-auto max-w-3xl rounded-card border border-error-text/30 bg-error-soft p-6 text-error-text" role="alert">
      <h1 className="mb-2 font-display text-2xl font-bold">{t('learningPath.errorTitle')}</h1>
      <p className="mb-4">{t('learningPath.errorDescription')}</p>
      <button
        type="button"
        onClick={() => pathQuery.refetch()}
        className="rounded-full border border-error-text/40 px-5 py-2 font-bold"
      >
        {t('learningPath.retry')}
      </button>
    </section>
  );
  const stats = data?.keys ?? [];
  const weakestKey = data?.recommendation?.weakestKey?.toLowerCase();
  const activeKey = stats.find(stat => stat.key.toLowerCase() === weakestKey)?.key
    ?? stats.find(stat => stat.status === 'in_progress')?.key;
  const groupNames = new Map((data?.groups ?? []).map(group => [group.id, group.name]));
  const groups = (data?.groups ?? []).map(group => ({
    id: String(group.id),
    title: group.name,
    description: [...(group.keys ?? '')].join(' / '),
    nodes: [...(group.keys ?? '')].map(key => {
      const stat = stats.find(item => item.key === key);
      const recommended = key.toLowerCase() === activeKey?.toLowerCase();
      const status = stat?.status === 'mastered' ? 'mastered'
        : stat?.status === 'locked' ? 'locked'
          : !stat ? 'unknown'
            : recommended ? 'recommended'
              : stat.status === 'in_progress' ? 'inProgress' : 'available';
      return {
        id: group.id + '-' + key,
        title: t('learningPath.keyTitle', { key: key.toUpperCase() }),
        status,
        keys: key,
        prerequisite: group.prerequisiteId
          ? t('learningPath.prerequisite', {
            group: groupNames.get(group.prerequisiteId) ?? t('learningPath.previousGroup'),
          })
          : undefined,
      };
    }),
  }));
  const currentKeyStats = (() => {
    const stat = stats.find(item => item.key.toLowerCase() === selectedKey.toLowerCase());
    return {
      key: selectedKey.toUpperCase(),
      status: t(`learningPath.state_${stat?.status ?? 'unknown'}`),
      accuracy: Number.isFinite(stat?.accuracy)
        ? stat.accuracy.toFixed(1) + '%'
        : t('dashboard.unavailable'),
      samples: Number.isFinite(stat?.attempts)
        ? stat.attempts
        : t('dashboard.unavailable'),
      latency: Number.isFinite(stat?.avgMs)
        ? Math.round(stat.avgMs) + ' ms'
        : t('dashboard.unavailable'),
    };
  })();
  return (
    <div className="max-w-240 my-0 mx-auto">
      {/* View Switcher Tabs */}
      <div className="flex justify-between items-center mb-7 flex-wrap gap-4">
        <div>
          <h1 className="font-display rtl:font-arabic text-[32px] leading-[44px] font-bold max-md:text-[24px] max-md:leading-[32px] mb-1">
            {t('learningPath.title')}
          </h1>
          <p className="text-[16px] leading-[26px] font-normal text-muted">
            {t('learningPath.description')}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/placement')}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border-control bg-surface px-3.5 text-xs font-bold text-ink transition hover:border-learning-accent hover:text-learning-strong"
            >
              <span>{t('placement.entryAction') || 'Diagnostic Placement'}</span>
              <ArrowRightIcon size={12} className="rtl:rotate-180" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/review')}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border-control bg-surface px-3.5 text-xs font-bold text-ink transition hover:border-learning-accent hover:text-learning-strong"
            >
              <span>{t('review.entryAction') || 'Due Reviews'}</span>
              <ArrowRightIcon size={12} className="rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          className="flex bg-subtle p-1 rounded-full border border-border-subtle flex-wrap"
        >
          <button
            type="button"
            onClick={() => setActiveTab('path')}
            className={[
              "min-h-11 py-2 px-4.5 rounded-full border-0 cursor-pointer font-bold text-[14px]",
              activeTab === 'path' ? 'bg-surface text-ink shadow-card' : 'bg-transparent text-muted shadow-none',
            ].filter(Boolean).join(' ')}
          >
            {t('learningPath.guidedPath')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('map')}
            className={[
              "min-h-11 py-2 px-4.5 rounded-full border-0 cursor-pointer font-bold text-[14px]",
              activeTab === 'map' ? 'bg-surface text-ink shadow-card' : 'bg-transparent text-muted shadow-none',
            ].filter(Boolean).join(' ')}
          >
            {t('learningPath.keyboardMap')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('courses')}
            className={[
              "min-h-11 py-2 px-4.5 rounded-full border-0 cursor-pointer font-bold text-[14px]",
              activeTab === 'courses' ? 'bg-surface text-ink shadow-card' : 'bg-transparent text-muted shadow-none',
            ].filter(Boolean).join(' ')}
          >
            {t('learningPath.coursePathsTab') || 'Course Paths'}
          </button>
        </div>
      </div>

      {activeTab === 'courses' ? (
        <EnrolledCoursePathSection onStartExercise={onStartExercise} />
      ) : activeTab === 'path' ? (

        /* Duolingo-style Vertical Learning Path */
        <div className="flex flex-col gap-8">
          {groups.length === 0 && (
            <p className="rounded-card border border-border-subtle bg-surface p-6 text-muted shadow-card">
              {t('dashboard.noGroups')}
            </p>
          )}
          {groups.map((group) => (
            <div key={group.id} className="bg-surface border border-border-subtle rounded-card shadow-card [transition:translate_var(--motion-fast),_box-shadow_var(--motion-fast),_border-color_var(--motion-fast)] p-7">
              <div className="mb-6">
                <h2 className="font-display rtl:font-arabic leading-[34px] font-bold text-[20px] mb-1">
                  {group.title}
                </h2>
                <p className="text-muted text-[14px]">
                  {group.description}
                </p>
              </div>

              {/* Node Sequence */}
              <div className="relative flex flex-col items-center gap-5 before:absolute before:inset-y-8 before:start-[27px] before:border-s-2 before:border-dashed before:border-border-control">
                {group.nodes.map((node, nIdx) => {
                  const isRec = node.status === 'recommended';
                  const isMastered = node.status === "mastered";
                  const isLocked = node.status === 'locked';
                  const isUnknown = node.status === 'unknown';

                  return (
                    <div
                      key={node.id}
                      className="flex w-full max-w-105 items-center gap-5"
                    >
                      {/* Node Circle */}
                      <button
                        type="button"
                        aria-label={`${node.title}: ${t(`learningPath.state_${node.status}`)}`}
                        disabled={isLocked || isMastered || isUnknown}
                        onClick={() => onStartExercise(node)}
                        className={[
                          "relative z-10 flex h-[72px] w-[82px] shrink-0 items-center justify-center rounded-[7px] border-2 border-b-4",
                          isRec ? 'border-learning-lip bg-learning-accent' : isMastered ? "border-success-accent bg-success-soft" : isLocked || isUnknown ? "border-border-control bg-disabled-bg" : "border-border-control bg-surface",
                          isRec ? "text-learning-foreground shadow-node" : isMastered ? "text-success-text" : isLocked || isUnknown ? "text-disabled-text" : "text-ink",
                          isLocked || isUnknown ? 'cursor-not-allowed' : 'cursor-pointer',
                        ].filter(Boolean).join(' ')}
                      >
                        {isMastered && <CheckIcon size={24} />}
                        {isRec && <PlayIcon size={26} />}
                        {isLocked && <LockIcon size={20} />}
                        {isUnknown && <span className="font-bold" aria-hidden="true">?</span>}
                        {!isMastered && !isRec && !isLocked && !isUnknown && <span className="font-bold">{nIdx + 1}</span>}
                      </button>

                      {/* Node Label / Info */}
                      <div className="flex-1">
                        <div className={[
                               "font-bold text-[15px]",
                               isRec ? 'text-learning-strong' : 'text-ink',
                             ].filter(Boolean).join(' ')}>
                          {node.title}
                        </div>
                        {isRec && (
                          <span className="text-[12px] text-learning-accent font-bold">
                            {t('learningPath.state_recommended')}
                          </span>
                        )}
                        {isLocked && (
                          <span className="text-[12px] text-muted">
                            {node.prerequisite ?? t('learningPath.state_locked')}
                          </span>
                        )}
                        {isMastered && (
                          <span className="text-[12px] text-success-text">
                            {t('learningPath.masteredPassed')}
                          </span>
                        )}
                        {!isRec && !isLocked && !isMastered && (
                          <span className="text-[12px] text-muted">
                            {t(`learningPath.state_${node.status}`)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Keyboard Map & Key Analytics Tab */
        <div className="flex flex-col gap-6">
          <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card [transition:translate_var(--motion-fast),_box-shadow_var(--motion-fast),_border-color_var(--motion-fast)]">
            <h2 className="font-display rtl:font-arabic leading-[34px] font-bold text-[18px] mb-2">
              {t('learningPath.mapTitle')}
            </h2>
            <p className="text-[14px] text-muted mb-4">
              {t('learningPath.mapDescription')}
            </p>

            <KeyboardGuide nextChar={selectedKey} masteredKeys={new Set(stats.filter(stat => stat.status === 'mastered').map(stat => stat.key.toLowerCase()))} />

            {/* Quick Key Selection Palette */}
            <div className="flex justify-center gap-2 mt-5">
              {stats.slice(0, 8).map((stat) => { const k = stat.key.toLowerCase(); return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSelectedKey(k)}
                  className={[
                    "[direction:ltr]! text-left! [unicode-bidi:isolate] font-mono! py-1.5 px-3.5 rounded-full border border-border-subtle font-bold cursor-pointer",
                    selectedKey === k ? 'bg-learning-soft text-learning-strong' : 'bg-surface text-ink',
                  ].filter(Boolean).join(' ')}
                >
                  {t('learningPath.selectKey', { key: k.toUpperCase() })}
                </button>
              ); })}
            </div>
          </div>

          {/* Selected Key Evidence Inspector Card */}
          <div className="bg-surface border border-border-subtle rounded-card p-6 shadow-card [transition:translate_var(--motion-fast),_box-shadow_var(--motion-fast),_border-color_var(--motion-fast)] grid grid-cols-[repeat(auto-fit,_minmax(180px,_1fr))] gap-4">
            <div>
              <div className="text-[14px] leading-[22px] font-normal text-muted">{t('learningPath.selectedKey')}</div>
              <div className="font-display rtl:font-arabic text-[32px] leading-[44px] font-bold max-md:text-[24px] max-md:leading-[32px] [direction:ltr]! text-left! [unicode-bidi:isolate] font-mono! text-learning-strong">
                {currentKeyStats.key}
              </div>
              <div className="text-[13px] font-bold text-muted mt-1">
                {currentKeyStats.status}
              </div>
            </div>

            <div>
              <div className="text-[14px] leading-[22px] font-normal text-muted">{t('dashboard.rawAccuracy')}</div>
              <div className="font-display rtl:font-arabic text-[24px] leading-[34px] font-bold [direction:ltr]! text-left! [unicode-bidi:isolate] font-mono!">{currentKeyStats.accuracy}</div>
              <div className="text-[12px] text-muted mt-1">{t('learningPath.acrossAttempts')}</div>
            </div>

            <div>
              <div className="text-[14px] leading-[22px] font-normal text-muted">{t('learningPath.samplesRecorded')}</div>
              <div className="font-display rtl:font-arabic text-[24px] leading-[34px] font-bold [direction:ltr]! text-left! [unicode-bidi:isolate] font-mono!">{currentKeyStats.samples}</div>
              <div className="text-[12px] text-muted mt-1">{t('learningPath.serverEvidence')}</div>
            </div>

            <div>
              <div className="text-[14px] leading-[22px] font-normal text-muted">{t('learningPath.averageLatency')}</div>
              <div className="font-display rtl:font-arabic text-[24px] leading-[34px] font-bold [direction:ltr]! text-left! [unicode-bidi:isolate] font-mono!">{currentKeyStats.latency}</div>
              <div className="text-[12px] text-muted mt-1">{t('learningPath.serverTiming')}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
