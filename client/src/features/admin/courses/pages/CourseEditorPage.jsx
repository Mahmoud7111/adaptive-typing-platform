/**
 * Course Editor Page for Admins (SYS-58, SYS-62).
 * Supports creating new drafts, editing existing drafts, immutable published inspection,
 * successor draft branching, dirty-state tracking, and stale-edit conflict resolution.
 */
import { useState, useMemo, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useTranslation } from '../../../../i18n/useTranslation.js';
import {
  useAdminCourse,
  useSaveCourseDraft,
  useCreateSuccessorDraft,
  useArchiveCourse,
  useAdminCourseScenario,
} from '../hooks/useAdminCourses.js';
import { CourseMetadataForm } from '../components/CourseMetadataForm.jsx';
import { UnitEditor } from '../components/UnitEditor.jsx';
import { PublishCourseDialog } from '../components/PublishCourseDialog.jsx';
import { classifyCourseDraftSaveError } from '../courseDraftErrors.js';
import {
  filterVisibleUnitErrors,
  listNestedValidationErrors,
  prepareCourseForSave,
  validateAdminCourseForm,
} from '../courseFormValidation.js';
import { setAdminCourseScenario } from '../../../../api/adminCourses.js';
import { Loading } from '../../../../components/Loading.jsx';
import { ErrorMessage } from '../../../../components/ErrorMessage.jsx';
import { Dialog } from '../../../../components/ui/Dialog.jsx';
import {
  AlertCircleIcon,
  CheckIcon,
  RotateCcwIcon,
  PlusIcon,
  PlayIcon,
  ShieldIcon,
} from '../../../../components/ui/Icons.jsx';
import { validateCourseGraph } from '@typeflow/shared';

const BLANK_DRAFT = {
  id: '',
  versionId: '',
  versionLabel: 'v1.0.0-draft',
  slug: '',
  title: '',
  description: '',
  level: 'beginner',
  topic: 'foundations',
  status: 'draft',
  estimatedHours: 3.5,
  keyFocus: '',
  prerequisites: [],
  objectives: ['Master foundational typing rhythm'],
  revision: 1,
  units: [],
};

function CourseEditorForm({
  initialCourse,
  isNew,
  scenario,
  setScenario,
  onRefetch,
}) {
  const navigate = useNavigate();
  const { t, isRTL } = useTranslation();

  const saveMutation = useSaveCourseDraft();
  const successorMutation = useCreateSuccessorDraft();
  const archiveMutation = useArchiveCourse();

  const [formState, setFormState] = useState(initialCourse);
  const [initialSnapshot, setInitialSnapshot] = useState(() => JSON.stringify(initialCourse));
  const [saveErrors, setSaveErrors] = useState({});
  const [touched, setTouched] = useState({ fields: {}, units: {}, lessons: {} });
  const [showAllErrors, setShowAllErrors] = useState(false);
  const [conflictData, setConflictData] = useState(null);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState(false);
  const [activeTab, setActiveTab] = useState('metadata'); // 'metadata' | 'units'
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [showPublishDialog, setShowPublishDialog] = useState(false);

  // Reviewer scenarios live in module memory, so leaving the editor must clear
  // any simulated failure to avoid a false conflict banner on later course edits.
  useEffect(() => {
    return () => setAdminCourseScenario('default');
  }, []);

  const isDirty = JSON.stringify(formState) !== initialSnapshot;
  const isReadOnly = formState.status === 'published' || formState.status === 'archived';
  const validation = useMemo(() => validateCourseGraph(formState), [formState]);

  // Live validation keeps inline feedback current while allowing a trailing
  // comma in the keys input until a save is attempted or a failed save is shown.
  const liveValidation = useMemo(
    () =>
      validateAdminCourseForm(formState, t, {
        allowTrailingKeysSeparator: !showAllErrors,
      }),
    [formState, t, showAllErrors],
  );

  const visibleErrors = useMemo(() => {
    const next = {};
    for (const [field, fieldMessage] of Object.entries(liveValidation.errors)) {
      if (showAllErrors || touched.fields[field]) {
        next[field] = fieldMessage;
      }
    }
    for (const [field, fieldMessage] of Object.entries(saveErrors)) {
      if (field !== 'general' && fieldMessage) {
        next[field] = fieldMessage;
      }
    }
    return next;
  }, [liveValidation.errors, saveErrors, showAllErrors, touched.fields]);

  const visibleUnitErrors = useMemo(
    () =>
      filterVisibleUnitErrors(liveValidation.unitErrors, {
        showAll: showAllErrors,
        touchedUnits: touched.units,
        touchedLessons: touched.lessons,
      }),
    [liveValidation.unitErrors, showAllErrors, touched.units, touched.lessons],
  );

  const nestedValidationErrors = useMemo(
    () => listNestedValidationErrors(visibleUnitErrors, formState.units || []),
    [visibleUnitErrors, formState.units],
  );

  const handleMetadataChange = (field, value) => {
    setFormState((prev) => ({
      ...prev,
      [field]: value,
    }));
    setTouched((prev) => ({
      ...prev,
      fields: { ...prev.fields, [field]: true },
    }));
    setSaveErrors((prev) => {
      if (!Object.hasOwn(prev, field) && !Object.hasOwn(prev, 'general')) {
        return prev;
      }
      const copy = { ...prev };
      delete copy[field];
      delete copy.general;
      return copy;
    });
  };

  const handleUnitsChange = (updatedUnits, changeMeta = null) => {
    setFormState((prev) => ({
      ...prev,
      units: updatedUnits,
      totalUnits: updatedUnits.length,
      totalLessons: updatedUnits.reduce(
        (sum, u) => sum + (u.lessons?.length || u.lessonCount || 0),
        0,
      ),
    }));
    setSaveErrors((prev) => {
      if (!Object.hasOwn(prev, 'general')) {
        return prev;
      }
      const copy = { ...prev };
      delete copy.general;
      return copy;
    });

    if (changeMeta?.lessonKey && changeMeta?.field) {
      const touchKey = `${changeMeta.lessonKey}::${changeMeta.field}`;
      setTouched((prev) => ({
        ...prev,
        lessons: { ...prev.lessons, [touchKey]: true },
      }));
    } else if (changeMeta?.unitKey && changeMeta?.field) {
      const touchKey = `${changeMeta.unitKey}::${changeMeta.field}`;
      setTouched((prev) => ({
        ...prev,
        units: { ...prev.units, [touchKey]: true },
      }));
    }
  };

  const validateForm = () => {
    const result = validateAdminCourseForm(formState, t);
    if (!result.valid) {
      setShowAllErrors(true);
      // Jump to the tab that contains the first blocking field errors.
      setActiveTab(Object.keys(result.errors).length > 0 ? 'metadata' : 'units');
      return false;
    }
    return true;
  };

  const handleSaveDraft = async (forceSave = false) => {
    if (isReadOnly) return;
    if (!validateForm()) {
      return;
    }

    setConflictData(null);
    setSaveSuccessNotice(false);
    setSaveErrors({});

    const payload = prepareCourseForSave(formState);
    const expectedRevision = Number(payload.revision) || 1;

    try {
      const res = await saveMutation.mutateAsync({
        courseData: payload,
        options: { forceSave },
      });

      if (res?.course) {
        setFormState(res.course);
        setInitialSnapshot(JSON.stringify(res.course));
        setSaveErrors({});
        setTouched({ fields: {}, units: {}, lessons: {} });
        setShowAllErrors(false);
        setSaveSuccessNotice(true);
        setTimeout(() => setSaveSuccessNotice(false), 5000);
        if (scenario !== 'default') {
          setScenario('default');
        }

        if (isNew && res.course.id) {
          navigate(`/admin/courses/${res.course.id}/edit`, { replace: true });
        }
      }
    } catch (err) {
      const failure = classifyCourseDraftSaveError(err, t);
      if (failure.kind === 'conflict') {
        // Stale-edit conflict detected (SYS-62). A simulated reviewer scenario
        // is one-shot: reset it so retrying with forceSave can reach the API.
        setConflictData({
          message: failure.message,
          expectedRevision,
          serverRevision:
            typeof err?.serverRevision === 'number' ? err.serverRevision : null,
        });
        if (scenario !== 'default') {
          setScenario('default');
        }
      } else if (failure.kind === 'field') {
        // Keep the draft on screen and point at the conflicting field.
        setSaveErrors({ [failure.field]: failure.message });
        setActiveTab('metadata');
      } else {
        setSaveErrors({ general: failure.message });
      }
    }
  };

  const handleCreateSuccessorDraft = async () => {
    if (!formState.id) return;
    try {
      const res = await successorMutation.mutateAsync(formState.id);
      if (res?.course?.id) {
        navigate(`/admin/courses/${res.course.id}/edit`);
      }
    } catch (err) {
      setSaveErrors({
        general: err?.message || 'Failed to branch successor draft.',
      });
    }
  };

  const handleArchiveCourse = async () => {
    if (!formState.id) return;
    const confirm = window.confirm(
      t('adminCourses.confirmArchivePrompt') ||
        'Are you sure you want to archive this course? It will be marked read-only and closed to new student enrollments.',
    );
    if (!confirm) return;

    try {
      const res = await archiveMutation.mutateAsync(formState.id);
      if (res?.course) {
        setFormState(res.course);
        setInitialSnapshot(JSON.stringify(res.course));
        setSaveErrors({});
        setTouched({ fields: {}, units: {}, lessons: {} });
        setShowAllErrors(false);
      }
    } catch (err) {
      setSaveErrors({ general: err?.message || 'Failed to archive course.' });
    }
  };

  const handleReloadLatest = async () => {
    setConflictData(null);
    setSaveErrors({});
    setTouched({ fields: {}, units: {}, lessons: {} });
    setShowAllErrors(false);
    if (onRefetch) {
      const res = await onRefetch();
      if (res?.data?.course) {
        setFormState(res.data.course);
        setInitialSnapshot(JSON.stringify(res.data.course));
      }
    }
  };

  const handleBackClick = (e) => {
    if (isDirty) {
      e.preventDefault();
      setShowDiscardConfirm(true);
    }
  };

  return (
    <div className="mx-auto my-0 max-w-270 pb-12">
      {/* Reviewer Demonstration Scenario Switcher */}
      <aside
        aria-label="Reviewer demonstration controls"
        className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-control border border-border-subtle bg-subtle/70 px-4 py-2.5 text-[13px]"
      >
        <div className="flex items-center gap-2">
          <span className="font-bold text-ink">Reviewer Scenario (FE-22):</span>
          <select
            value={scenario}
            onChange={(e) => setScenario(e.target.value)}
            aria-label="Select simulation scenario for review"
            className="rounded-control border border-border-control bg-surface px-2.5 py-1 text-[13px] font-medium text-ink"
          >
            <option value="default">Default (Normal Draft Saving)</option>
            <option value="conflict">Simulate Stale-Edit Conflict (409)</option>
            <option value="serverError">Simulate Server Error (500)</option>
          </select>
        </div>
        <span className="rounded bg-surface px-2 py-0.5 font-mono text-[11px] text-muted shadow-xs">
          SYS-58 / SYS-62 Fixture Mode
        </span>
      </aside>

      {scenario !== 'default' && (
        <div
          role="status"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-control border border-warning-accent bg-warning-soft/50 px-4 py-3 text-[13px] text-ink"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircleIcon
              size={17}
              className="mt-0.5 shrink-0 text-warning-text"
              aria-hidden="true"
            />
            <div>
              <p className="font-bold">
                {t('adminCourses.scenarioWarningTitle') ||
                  'Reviewer simulation is active'}
              </p>
              <p className="mt-0.5 text-muted">
                {scenario === 'conflict'
                  ? t('adminCourses.scenarioWarningConflict') ||
                    'Saving will simulate a stale-edit conflict until you reset the scenario.'
                  : scenario === 'serverError'
                    ? t('adminCourses.scenarioWarningServerError') ||
                      'Saving will simulate a server error until you reset the scenario.'
                    : t('adminCourses.scenarioWarningGeneral') ||
                      'Reviewer fixture behavior is active for this screen.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setScenario('default')}
            className="inline-flex min-h-8 items-center rounded-control border border-border-control bg-surface px-3 text-[12px] font-bold text-ink transition-colors hover:bg-subtle"
          >
            {t('adminCourses.resetScenario') || 'Reset to Default'}
          </button>
        </div>
      )}

      {/* Navigation and Actions Header */}
      <div className="mb-6 flex flex-col items-start justify-between gap-4 border-b border-border-subtle pb-5 md:flex-row md:items-center">
        <div>
          <div className="mb-1.5 flex items-center gap-2">
            <Link
              to="/admin/courses"
              onClick={handleBackClick}
              className="inline-flex items-center gap-1 text-[13px] font-bold text-muted transition-colors hover:text-ink"
            >
              <span className={isRTL ? 'rotate-180' : ''}>←</span>
              <span>{t('adminCourses.backToCourses') || 'Back to Courses'}</span>
            </Link>
            {isDirty && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-bold text-warning-text">
                <span className="size-1.5 rounded-full bg-warning-accent" />
                {t('adminCourses.unsavedChanges') || 'Unsaved Changes'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-[26px] font-bold text-ink md:text-[30px]">
              {isNew
                ? t('adminCourses.newCourseTitle') || 'New Course Draft'
                : formState.title || 'Untitled Course'}
            </h1>

            {/* Version Badge */}
            <span className="rounded-control bg-subtle px-2.5 py-1 font-mono text-[13px] font-bold text-ink">
              {formState.versionLabel || 'v1.0.0-draft'}
            </span>

            {/* Status Badge */}
            <span
              className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${
                formState.status === 'published'
                  ? 'bg-success-soft text-success-text'
                  : formState.status === 'archived'
                    ? 'bg-subtle text-muted'
                    : 'bg-warning-soft text-warning-text'
              }`}
            >
              {formState.status === 'published'
                ? t('adminCourses.publishedBadge') || 'Published (Immutable)'
                : formState.status === 'archived'
                  ? t('adminCourses.archivedBadge') || 'Archived'
                  : t('adminCourses.draftBadge') || 'Draft'}
            </span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {isReadOnly ? (
            <>
              {formState.status === 'published' && (
                <button
                  type="button"
                  onClick={handleCreateSuccessorDraft}
                  disabled={successorMutation.isPending}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-control bg-action-primary px-4 text-[13px] font-bold text-action-foreground shadow-sm transition-colors hover:bg-action-hover disabled:opacity-50"
                >
                  <PlusIcon size={15} aria-hidden="true" />
                  <span>
                    {successorMutation.isPending
                      ? t('adminCourses.creatingSuccessor') || 'Branching…'
                      : t('adminCourses.createSuccessor') || 'Create Successor Draft'}
                  </span>
                </button>
              )}

              {formState.status !== 'archived' && (
                <button
                  type="button"
                  onClick={handleArchiveCourse}
                  disabled={archiveMutation.isPending}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-border-subtle bg-surface px-3.5 text-[13px] font-bold text-muted transition-colors hover:border-error-border hover:text-error-text"
                >
                  {t('adminCourses.archiveCourse') || 'Archive Course'}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleSaveDraft(false)}
                disabled={saveMutation.isPending || !isDirty}
                className="inline-flex min-h-10 items-center gap-2 rounded-control bg-action-primary px-5 text-[14px] font-bold text-action-foreground shadow-sm transition-colors hover:bg-action-hover disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-text disabled:shadow-none"
              >
                {saveMutation.isPending ? (
                  <>
                    <span className="size-3.5 animate-spin rounded-full border-2 border-action-foreground border-t-transparent" />
                    <span>{t('adminCourses.saving') || 'Saving Draft…'}</span>
                  </>
                ) : (
                  <>
                    <CheckIcon size={16} aria-hidden="true" />
                    <span>{t('adminCourses.saveDraft') || 'Save Draft'}</span>
                  </>
                )}
              </button>

              {formState.id && (
                <>
                  <Link
                    to={`/admin/courses/${encodeURIComponent(formState.id)}/preview`}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-border-control bg-surface px-3.5 text-[13px] font-bold text-ink transition-colors hover:border-action-primary hover:text-action-primary"
                  >
                    <PlayIcon size={14} aria-hidden="true" />
                    <span>{t('adminCourses.previewCourse') || 'Preview Path'}</span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => setShowPublishDialog(true)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-learning-accent bg-learning-soft px-3.5 text-[13px] font-bold text-learning-strong transition-colors hover:bg-learning-accent hover:text-white"
                  >
                    <ShieldIcon size={14} aria-hidden="true" />
                    <span>{t('adminCourses.publishCourse') || 'Publish'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleArchiveCourse}
                    className="inline-flex min-h-10 items-center rounded-control border border-border-subtle bg-surface px-3.5 text-[13px] font-bold text-muted transition-colors hover:text-error-text"
                  >
                    {t('adminCourses.archiveDraft') || 'Archive Draft'}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Immutable Notice Banner */}
      {isReadOnly && (
        <div
          role="note"
          className="mb-6 flex items-start gap-3 rounded-card border border-border-subtle bg-subtle p-4 text-[14px]"
        >
          <AlertCircleIcon size={20} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
          <div className="flex-1">
            <h4 className="font-bold text-ink">
              {t('adminCourses.immutableTitle') || 'Published Course Version is Immutable (SYS-62)'}
            </h4>
            <p className="mt-1 text-muted">
              {t('adminCourses.immutableDescription') ||
                'To protect active student enrollments and historical replay evidence, modifications cannot be directly saved to a published or archived course. Click "Create Successor Draft" to draft an upgraded version (e.g. v2.0.0-draft).'}
            </p>
          </div>
        </div>
      )}

      {/* Stale-Edit Conflict Banner (SYS-62) */}
      {conflictData && (
        <div
          role="alert"
          className="mb-6 rounded-card border-2 border-warning-accent bg-warning-soft/40 p-5 text-ink shadow-sm"
        >
          <div className="flex items-start gap-3">
            <AlertCircleIcon
              size={22}
              className="mt-0.5 shrink-0 text-warning-text"
              aria-hidden="true"
            />
            <div className="flex-1">
              <h4 className="font-display text-[16px] font-bold text-ink">
                {t('adminCourses.conflictTitle') || 'Stale-Edit Concurrency Conflict (SYS-62)'}
              </h4>
              <p className="mt-1 text-[14px] text-ink">
                {t('adminCourses.conflictMessage') ||
                  'This course draft changed on the server while you were editing, for example after a save from another tab or session. Your unsaved changes are preserved below and have NOT been lost.'}
              </p>
              <p className="mt-1 text-[12px] text-muted">
                {conflictData.serverRevision !== null
                  ? t('adminCourses.conflictRevisionDetail', {
                      expectedRevision: conflictData.expectedRevision,
                      serverRevision: conflictData.serverRevision,
                    }) ||
                    `Expected revision ${conflictData.expectedRevision}; server revision ${conflictData.serverRevision}.`
                  : t('adminCourses.conflictExpectedRevision', {
                      expectedRevision: conflictData.expectedRevision,
                    }) ||
                    `Your edit was based on revision ${conflictData.expectedRevision}.`}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleSaveDraft(true)}
                  disabled={saveMutation.isPending}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-control bg-action-primary px-4 text-[13px] font-bold text-action-foreground shadow-sm hover:bg-action-hover"
                >
                  {t('adminCourses.forceSave') || 'Overwrite with My Edits'}
                </button>

                <button
                  type="button"
                  onClick={handleReloadLatest}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-border-control bg-surface px-3.5 text-[13px] font-bold text-ink hover:bg-subtle"
                >
                  <RotateCcwIcon size={14} aria-hidden="true" />
                  <span>{t('adminCourses.reloadDraft') || 'Discard & Reload Latest Version'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Save Success Notice */}
      {saveSuccessNotice && (
        <div
          role="status"
          className="mb-6 flex items-center gap-2.5 rounded-card border border-success-text/20 bg-success-soft p-4 text-[14px] font-semibold text-success-text"
        >
          <CheckIcon size={18} aria-hidden="true" />
          <span>{t('adminCourses.savedSuccess') || 'Course draft saved successfully.'}</span>
        </div>
      )}

      {/* General Form Error */}
      {saveErrors.general && (
        <div
          role="alert"
          className="mb-6 flex items-center gap-2.5 rounded-card border border-error-border bg-error-soft p-4 text-[14px] font-semibold text-error-text"
        >
          <AlertCircleIcon size={18} aria-hidden="true" />
          <span>{saveErrors.general}</span>
        </div>
      )}

      {/* Readable Validation Summary Banner (FE-32) */}
      {(Object.keys(visibleErrors).length > 0 ||
        nestedValidationErrors.length > 0 ||
        validation.issues.some((i) => i.severity === 'error')) && (
        <div
          role="alert"
          tabIndex={-1}
          className="mb-6 rounded-card border border-error-border bg-error-soft/50 p-4 text-[13px] text-error-text"
        >
          <div className="mb-1.5 flex items-center gap-2 font-bold">
            <AlertCircleIcon size={17} aria-hidden="true" />
            <span>
              {t('adminCourses.validationSummaryTitle') ||
                'Please resolve these course validation items before publishing:'}
            </span>
          </div>
          <ul className="list-disc space-y-1 ps-5">
            {Object.entries(visibleErrors).map(([key, msg]) => (
              <li key={`field-${key}`} className="break-words">
                <span className="font-mono font-bold">{key}:</span> {msg}
              </li>
            ))}
            {nestedValidationErrors.map((entry, idx) => (
              <li key={`nested-${entry.path}-${entry.field}-${idx}`} className="break-words">
                <span className="font-mono font-bold">
                  {entry.path} ({entry.field}):
                </span>{' '}
                {entry.message}
              </li>
            ))}
            {validation.issues
              .filter((issue) => issue.severity === 'error')
              .map((issue, idx) => (
                <li key={`dag-${issue.code}-${idx}`} className="break-words">
                  <span dir="ltr" className="font-mono font-bold [unicode-bidi:isolate]">
                    [{issue.code}]
                  </span>{' '}
                  {issue.message}
                </li>
              ))}
          </ul>
        </div>
      )}

      {/* Tab Navigation */}
      <nav
        aria-label="Course editor sections"
        className="mb-6 flex flex-wrap gap-2 border-b border-border-subtle"
      >
        <button
          type="button"
          onClick={() => setActiveTab('metadata')}
          className={`min-h-11 border-b-2 px-5 text-[14px] font-bold transition-colors ${
            activeTab === 'metadata'
              ? 'border-action-primary text-action-primary'
              : 'border-transparent text-muted hover:text-ink'
          }`}
        >
          {t('adminCourses.metadataTab') || 'Course Metadata & Objectives'}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('units')}
          className={`flex min-h-11 items-center gap-2 border-b-2 px-5 text-[14px] font-bold transition-colors ${
            activeTab === 'units'
              ? 'border-action-primary text-action-primary'
              : 'border-transparent text-muted hover:text-ink'
          }`}
        >
          <span>{t('adminCourses.unitsTab') || 'Curriculum Units'}</span>
          <span className="rounded-full bg-subtle px-2 py-0.5 font-mono text-[11px] text-muted">
            {formState.units?.length || 0}
          </span>
        </button>
      </nav>

      {/* Tab Content */}
      {activeTab === 'metadata' && (
        <CourseMetadataForm
          values={formState}
          onChange={handleMetadataChange}
          errors={visibleErrors}
          readOnly={isReadOnly}
        />
      )}

      {activeTab === 'units' && (
        <UnitEditor
          units={formState.units || []}
          onChange={handleUnitsChange}
          errors={visibleErrors}
          unitErrors={visibleUnitErrors}
          readOnly={isReadOnly}
          validationIssues={validation.issues}
        />
      )}

      {/* Publish Confirmation Dialog (SYS-62, SYS-63) */}
      <PublishCourseDialog
        open={showPublishDialog}
        onClose={() => setShowPublishDialog(false)}
        course={formState}
        isDirty={isDirty}
        onPublished={(publishedCourse) => {
          setFormState(publishedCourse);
          setInitialSnapshot(JSON.stringify(publishedCourse));
          setSaveErrors({});
          setTouched({ fields: {}, units: {}, lessons: {} });
          setShowAllErrors(false);
          setSaveSuccessNotice(true);
        }}
      />

      {/* Discard Unsaved Changes Confirm Dialog */}
      <Dialog
        open={showDiscardConfirm}
        onClose={() => setShowDiscardConfirm(false)}
        title={t('adminCourses.discardConfirmTitle') || 'Discard Unsaved Changes?'}
      >
        <div className="p-1">
          <p className="text-[14px] text-muted leading-[22px]">
            {t('adminCourses.discardConfirmMessage') ||
              'You have modified this course draft without saving. Leaving now will discard all unsaved edits.'}
          </p>
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowDiscardConfirm(false)}
              className="inline-flex min-h-10 items-center rounded-control border border-border-control bg-surface px-4 text-[13px] font-bold text-ink hover:bg-subtle"
            >
              {t('common.cancel') || 'Keep Editing'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowDiscardConfirm(false);
                navigate('/admin/courses');
              }}
              className="inline-flex min-h-10 items-center rounded-control bg-error-text px-4 text-[13px] font-bold text-surface shadow-sm hover:opacity-90"
            >
              {t('adminCourses.discardAndLeave') || 'Discard & Leave'}
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

export function CourseEditorPage() {
  const { courseId } = useParams();
  const { t } = useTranslation();
  const isNew = !courseId || courseId === 'new';

  const { data, isLoading, isError, error, refetch } = useAdminCourse(courseId);
  const { scenario, setScenario } = useAdminCourseScenario();

  if (isLoading && !isNew) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-8">
        <Loading message={t('adminCourses.loadingCourse') || 'Loading course draft…'} />
      </div>
    );
  }

  if (isError && !isNew) {
    return (
      <div className="mx-auto max-w-270 p-6">
        <ErrorMessage error={error} onRetry={() => refetch()} />
        <div className="mt-4">
          <Link
            to="/admin/courses"
            className="inline-flex min-h-10 items-center font-bold text-action-link"
          >
            ← {t('adminCourses.backToCourses') || 'Back to Course List'}
          </Link>
        </div>
      </div>
    );
  }

  const initialCourse = isNew ? BLANK_DRAFT : (data?.course || BLANK_DRAFT);
  // Key only by course identity so background query refetches (for example after
  // save invalidation) never remount the form and discard unsaved local edits.
  const formKey = isNew ? 'new-draft' : `course-${initialCourse.id}`;

  return (
    <CourseEditorForm
      key={formKey}
      initialCourse={initialCourse}
      isNew={isNew}
      scenario={scenario}
      setScenario={setScenario}
      onRefetch={refetch}
    />
  );
}
