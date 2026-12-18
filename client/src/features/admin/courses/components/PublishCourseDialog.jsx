/**
 * Publication Confirmation Dialog for Admin Course Drafts (SYS-58, SYS-62, SYS-63).
 * Enforces DAG/content validation before publication, explains immutability guarantees,
 * allows setting the release version label, and surfaces stale-edit/publication conflicts.
 */
import { useState, useMemo } from 'react';
import { useTranslation } from '../../../../i18n/useTranslation.js';
import { Dialog } from '../../../../components/ui/Dialog.jsx';
import { usePublishCourse } from '../hooks/useAdminCourses.js';
import { validateCourseGraph } from '@typeflow/shared';
import {
  AlertCircleIcon,
  CheckIcon,
  ShieldIcon,
} from '../../../../components/ui/Icons.jsx';

export function PublishCourseDialog({
  open,
  onClose,
  course,
  isDirty = false,
  onPublished,
}) {
  const { t } = useTranslation();
  const publishMutation = usePublishCourse();

  const defaultReleaseLabel = useMemo(() => {
    const raw = course?.versionLabel || 'v1.0.0-draft';
    return raw.replace(/-draft$/i, '') || 'v1.0.0';
  }, [course?.versionLabel]);

  const [versionLabel, setVersionLabel] = useState(defaultReleaseLabel);
  const [publishError, setPublishError] = useState(null);

  const validation = useMemo(() => {
    if (!course) return { valid: false, issues: [] };
    return validateCourseGraph(course);
  }, [course]);

  const handleConfirmPublish = async () => {
    if (!course?.id || !validation.valid || isDirty) return;
    setPublishError(null);
    try {
      const result = await publishMutation.mutateAsync({
        courseId: course.id,
        versionLabel: versionLabel.trim() || defaultReleaseLabel,
        revision: course.revision,
      });
      if (onPublished) {
        onPublished(result.course);
      }
      onClose();
    } catch (err) {
      setPublishError({
        status: err?.status,
        code: err?.code,
        messageKey: err?.messageKey,
        message: err?.message || 'Failed to publish course draft.',
      });
    }
  };

  const canPublish = Boolean(course?.id) && validation.valid && !isDirty && !publishMutation.isPending;
  const publishErrorMessage =
    publishError?.messageKey &&
    t(publishError.messageKey) !== publishError.messageKey
      ? t(publishError.messageKey)
      : publishError?.message;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={t('adminCourses.publishDialogTitle') || 'Publish Immutable Course Version'}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-dialog border border-border-subtle bg-surface p-6 text-ink shadow-xl"
    >
      <div className="mb-4 flex items-center gap-2.5">
        <ShieldIcon size={22} className="shrink-0 text-action-primary" aria-hidden="true" />
        <h3 className="font-display text-[19px] font-extrabold text-ink">
          {t('adminCourses.publishDialogTitle') || 'Publish Immutable Course Version'}
        </h3>
      </div>

      {/* Immutability Guarantee Notice (SYS-62) */}
      <div className="mb-4 rounded-control border border-border-subtle bg-subtle/60 p-3.5 text-[13px] text-ink">
        <p className="font-semibold">
          {t('adminCourses.publishImmutableWarning') ||
            'Once published, this course version becomes permanently immutable to protect active student enrollments.'}
        </p>
        <p className="mt-1 text-muted">
          {t('adminCourses.publishSuccessorHint') ||
            'Any future curriculum updates will require branching a new successor draft.'}
        </p>
      </div>

      {/* Unsaved Edits Blocker */}
      {isDirty && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-control border border-warning-border bg-warning-soft/50 p-3 text-[13px] text-ink"
        >
          <AlertCircleIcon size={16} className="mt-0.5 shrink-0 text-warning-text" aria-hidden="true" />
          <span>
            {t('adminCourses.saveBeforePublish') ||
              'You have unsaved draft changes. Please save your draft before publishing.'}
          </span>
        </div>
      )}

      {/* Graph Validation Status */}
      <div className="mb-4">
        {validation.valid ? (
          <div className="flex items-center gap-2 rounded-control border border-success-text/20 bg-success-soft px-3 py-2.5 text-[13px] font-semibold text-success-text">
            <CheckIcon size={16} aria-hidden="true" />
            <span>
              {t('adminCourses.validationPassed') ||
                'All graph, prerequisite DAG, and completion policy checks passed.'}
            </span>
          </div>
        ) : (
          <div
            role="alert"
            className="rounded-control border border-error-border bg-error-soft/50 p-3 text-[13px] text-error-text"
          >
            <div className="mb-1.5 flex items-center gap-1.5 font-bold">
              <AlertCircleIcon size={16} aria-hidden="true" />
              <span>
                {t('adminCourses.publishBlockedByValidation') ||
                  'Publication blocked due to curriculum validation errors:'}
              </span>
            </div>
            <ul className="max-h-36 list-disc space-y-1 overflow-y-auto ps-5 text-[12px]">
              {validation.issues.map((issue, idx) => (
                <li key={`${issue.code}-${idx}`}>
                  <span className="font-mono font-bold">[{issue.code}]</span> {issue.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Release Version Label */}
      {validation.valid && !isDirty && (
        <div className="mb-5">
          <label
            htmlFor="publish-version-label"
            className="mb-1.5 block text-[13px] font-bold text-ink"
          >
            {t('adminCourses.releaseVersionLabel') || 'Release Version Label'}
          </label>
          <input
            id="publish-version-label"
            type="text"
            dir="ltr"
            value={versionLabel}
            onChange={(e) => setVersionLabel(e.target.value)}
            placeholder="v1.0.0"
            className="h-10 w-full rounded-control border border-border-control bg-page px-3 font-mono text-[14px] text-ink focus:border-action-primary focus:outline-none"
          />
        </div>
      )}

      {/* Stale-Edit / Publication Conflict Alert */}
      {publishError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-control border border-error-border bg-error-soft p-3 text-[13px] text-error-text"
        >
          <AlertCircleIcon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-bold">
              {publishError.status === 409
                ? t('adminCourses.publishConflictTitle') || 'Publication Conflict (409)'
                : t('adminCourses.publishErrorTitle') || 'Publication Failed'}
            </p>
            <p className="mt-0.5">{publishErrorMessage}</p>
          </div>
        </div>
      )}

      {/* Dialog Actions */}
      <div className="flex items-center justify-end gap-3 border-t border-border-subtle pt-4">
        <button
          type="button"
          onClick={onClose}
          className="min-h-10 rounded-control border border-border-control bg-surface px-4 text-[13px] font-bold text-ink hover:bg-subtle"
        >
          {t('common.cancel') || 'Cancel'}
        </button>
        <button
          type="button"
          disabled={!canPublish}
          onClick={handleConfirmPublish}
          className="min-h-10 rounded-control bg-action-primary px-5 text-[13px] font-bold text-action-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {publishMutation.isPending
            ? t('adminCourses.publishing') || 'Publishing…'
            : t('adminCourses.confirmPublish') || 'Confirm & Publish'}
        </button>
      </div>
    </Dialog>
  );
}
