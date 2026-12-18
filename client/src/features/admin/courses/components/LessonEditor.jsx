/**
 * Lesson authoring component within course draft units (SYS-58, SYS-59, SYS-63).
 * Supports editing lesson metadata, introduced keys, shared skill completion criteria,
 * content references, and DAG prerequisites, with inline validation error highlighting.
 */
import { useState, useRef } from 'react';
import { useTranslation } from '../../../../i18n/useTranslation.js';
import {
  PlusIcon,
  TrashIcon,
  AlertCircleIcon,
  RotateCcwIcon as MoveUpIcon,
  ArrowRightIcon as MoveDownIcon,
} from '../../../../components/ui/Icons.jsx';
import {
  formatIntroducedKeysForInput,
  getLessonErrorKey,
  parseIntroducedKeysInput,
} from '../courseFormValidation.js';

/** Inline validation message for a single lesson field. */
function FieldError({ id, message }) {
  if (!message) {
    return null;
  }
  return (
    <p id={id} role="alert" className="mt-1 text-[12px] font-semibold text-error-text">
      {message}
    </p>
  );
}

/** Shared input styling that marks invalid fields without disabling editing. */
function fieldClass(hasError, extra = '') {
  return `w-full rounded-control border px-3 py-1.5 text-[13px] text-ink focus:border-action-primary focus:outline-none disabled:opacity-60 ${
    hasError
      ? 'border-error-text bg-error-soft/10'
      : 'border-border-control bg-surface'
  } ${extra}`;
}

export function LessonEditor({
  lessons = [],
  allCourseLessons = [],
  onChange,
  readOnly = false,
  validationIssues = [],
  lessonErrors = {},
}) {
  const { t } = useTranslation();
  const [expandedLessonId, setExpandedLessonId] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const addButtonRef = useRef(null);
  const moveRefs = useRef(new Map());

  const restoreFocus = (key) => {
    window.requestAnimationFrame(() => {
      const target = key ? moveRefs.current.get(key) : addButtonRef.current;
      target?.focus();
    });
  };

  const handleAddLesson = () => {
    if (readOnly) return;
    const nextIndex = lessons.length + 1;
    const newId = `l-draft-${Date.now().toString(36)}-${nextIndex}`;
    const newLesson = {
      id: newId,
      lessonIndex: nextIndex,
      title: `Lesson ${nextIndex}: New Drill`,
      type: 'lesson',
      keysIntroduced: [],
      allowedModes: ['practice'],
      difficulty: 'beginner',
      text: '',
      contentRef: '',
      prerequisites: [],
      completionCriteria: {
        minAccuracy: 92,
        targetWpm: 20,
      },
    };
    onChange([...lessons, newLesson]);
    setExpandedLessonId(newId);
  };

  const handleUpdateLesson = (index, field, value) => {
    if (readOnly) return;
    const lesson = lessons[index];
    const updated = lessons.map((l, i) => (i === index ? { ...l, [field]: value } : l));
    onChange(updated, {
      lessonIndex: index,
      lessonKey: getLessonErrorKey(lesson, index),
      field,
    });
  };

  const handleUpdateCriteria = (index, field, value) => {
    if (readOnly) return;
    const lesson = lessons[index];
    const updated = lessons.map((l, i) => {
      if (i !== index) return l;
      const current = l.completionCriteria || { minAccuracy: 92, targetWpm: 20 };
      return {
        ...l,
        completionCriteria: {
          ...current,
          [field]: value,
        },
      };
    });
    onChange(updated, {
      lessonIndex: index,
      lessonKey: getLessonErrorKey(lesson, index),
      field,
    });
  };

  // Keep the exact typed text (including commas) while storing parsed keys.
  const handleUpdateKeys = (index, rawValue) => {
    if (readOnly) return;
    const lesson = lessons[index];
    const parsed = parseIntroducedKeysInput(rawValue, {
      allowTrailingSeparator: true,
    });
    const updated = lessons.map((l, i) =>
      i === index
        ? { ...l, keysIntroducedInput: rawValue, keysIntroduced: parsed.keys }
        : l,
    );
    onChange(updated, {
      lessonIndex: index,
      lessonKey: getLessonErrorKey(lesson, index),
      field: 'keysIntroduced',
    });
  };

  const handleTogglePrerequisite = (index, prereqId) => {
    if (readOnly) return;
    const lesson = lessons[index];
    const current = Array.isArray(lesson.prerequisites) ? lesson.prerequisites : [];
    const exists = current.includes(prereqId);
    const nextPrereqs = exists
      ? current.filter((id) => id !== prereqId)
      : [...current, prereqId];
    handleUpdateLesson(index, 'prerequisites', nextPrereqs);
  };

  const handleMoveUp = (index) => {
    if (readOnly || index === 0) return;
    const moved = lessons[index];
    const reordered = [...lessons];
    const temp = reordered[index - 1];
    reordered[index - 1] = reordered[index];
    reordered[index] = temp;
    const normalized = reordered.map((l, i) => ({
      ...l,
      lessonIndex: i + 1,
    }));
    onChange(normalized);
    setStatusMessage(
      t('adminCourses.lessonReordered', { title: moved.title, position: index }) ||
        `Moved ${moved.title} to position ${index}.`,
    );
    restoreFocus(index - 1 === 0 ? `down-${moved.id}` : `up-${moved.id}`);
  };

  const handleMoveDown = (index) => {
    if (readOnly || index === lessons.length - 1) return;
    const moved = lessons[index];
    const reordered = [...lessons];
    const temp = reordered[index + 1];
    reordered[index + 1] = reordered[index];
    reordered[index] = temp;
    const normalized = reordered.map((l, i) => ({
      ...l,
      lessonIndex: i + 1,
    }));
    onChange(normalized);
    setStatusMessage(
      t('adminCourses.lessonReordered', { title: moved.title, position: index + 2 }) ||
        `Moved ${moved.title} to position ${index + 2}.`,
    );
    restoreFocus(index + 1 === lessons.length - 1 ? `up-${moved.id}` : `down-${moved.id}`);
  };

  const handleDelete = (index) => {
    if (readOnly) return;
    const removed = lessons[index];
    const remaining = lessons
      .filter((_, i) => i !== index)
      .map((l, i) => ({
        ...l,
        lessonIndex: i + 1,
      }));
    onChange(remaining);
    setStatusMessage(
      t('adminCourses.lessonDeleted', { title: removed.title }) ||
        `Removed lesson ${removed.title}.`,
    );
    const nextFocusLesson = remaining[index] || remaining[index - 1];
    restoreFocus(nextFocusLesson ? `toggle-${nextFocusLesson.id}` : null);
  };

  return (
    <div className="mt-4 min-w-0 border-t border-border-subtle pt-4">
      <div className="sr-only" role="status" aria-live="polite">
        {statusMessage}
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-bold uppercase tracking-wider text-muted">
          {t('adminCourses.lessonsInUnit') || 'Drafted Lessons in Unit'} ({lessons.length})
        </span>
        {!readOnly && (
          <button
            ref={addButtonRef}
            type="button"
            onClick={handleAddLesson}
            className="inline-flex min-h-8 items-center gap-1 rounded-control border border-border-control bg-surface px-2.5 text-[12px] font-bold text-ink transition-colors hover:border-action-primary hover:text-action-primary"
          >
            <PlusIcon size={13} aria-hidden="true" />
            <span>{t('adminCourses.addLesson') || 'Add Lesson'}</span>
          </button>
        )}
      </div>

      {lessons.length === 0 ? (
        <p className="rounded-control border border-dashed border-border-subtle bg-page/50 px-3 py-3 text-center text-[13px] text-muted">
          {t('adminCourses.noLessonsInUnit') || 'No lessons in this unit yet. Add a lesson to define drills and objectives.'}
        </p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {lessons.map((lesson, idx) => {
            const isExpanded = expandedLessonId === lesson.id;
            const nodeIssues = validationIssues.filter((issue) => issue.nodeId === lesson.id);
            const lessonKey = getLessonErrorKey(lesson, idx);
            const fieldErrors = lessonErrors?.[lessonKey] || {};
            const nodeErrorCount = nodeIssues.filter((issue) => issue.severity === 'error').length;
            const fieldErrorCount = Object.keys(fieldErrors).length;
            const hasErrors = nodeErrorCount > 0 || fieldErrorCount > 0;
            const keysInputValue =
              typeof lesson.keysIntroducedInput === 'string'
                ? lesson.keysIntroducedInput
                : formatIntroducedKeysForInput(lesson.keysIntroduced);
            const prereqs = Array.isArray(lesson.prerequisites) ? lesson.prerequisites : [];
            const availablePrereqs = allCourseLessons.filter((item) => item.id !== lesson.id);

            return (
              <div
                key={lesson.id}
                className={`rounded-control border transition-colors ${
                  hasErrors
                    ? 'border-error-border bg-error-soft/20'
                    : 'border-border-subtle bg-page/60'
                }`}
              >
                {/* Lesson Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <button
                    ref={(el) => {
                      if (el) moveRefs.current.set(`toggle-${lesson.id}`, el);
                      else moveRefs.current.delete(`toggle-${lesson.id}`);
                    }}
                    type="button"
                    onClick={() => setExpandedLessonId(isExpanded ? null : lesson.id)}
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-start"
                    aria-expanded={isExpanded}
                  >
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface font-mono text-[11px] font-bold text-ink shadow-xs">
                      {lesson.lessonIndex || idx + 1}
                    </span>
                    <span dir="auto" className="min-w-0 break-words text-[13px] font-bold text-ink">
                      {lesson.title || 'Untitled Lesson'}
                    </span>
                    <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] font-semibold uppercase text-muted">
                      {lesson.type || 'lesson'}
                    </span>
                    {hasErrors && (
                      <span className="inline-flex items-center gap-1 rounded bg-error-soft px-1.5 py-0.5 text-[11px] font-bold text-error-text">
                        <AlertCircleIcon size={12} aria-hidden="true" />
                        <span>{nodeErrorCount + fieldErrorCount}</span>
                      </span>
                    )}
                  </button>

                  {!readOnly && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        ref={(el) => {
                          if (el) moveRefs.current.set(`up-${lesson.id}`, el);
                          else moveRefs.current.delete(`up-${lesson.id}`);
                        }}
                        type="button"
                        onClick={() => handleMoveUp(idx)}
                        disabled={idx === 0}
                        aria-label={`Move ${lesson.title} up`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-border-subtle bg-surface text-muted transition-colors hover:text-ink disabled:opacity-30"
                      >
                        <MoveUpIcon size={12} className="-rotate-90" aria-hidden="true" />
                      </button>
                      <button
                        ref={(el) => {
                          if (el) moveRefs.current.set(`down-${lesson.id}`, el);
                          else moveRefs.current.delete(`down-${lesson.id}`);
                        }}
                        type="button"
                        onClick={() => handleMoveDown(idx)}
                        disabled={idx === lessons.length - 1}
                        aria-label={`Move ${lesson.title} down`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-border-subtle bg-surface text-muted transition-colors hover:text-ink disabled:opacity-30"
                      >
                        <MoveDownIcon size={12} className="rotate-90" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(idx)}
                        aria-label={`Delete ${lesson.title}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-border-subtle bg-surface text-muted transition-colors hover:border-error-border hover:text-error-text"
                      >
                        <TrashIcon size={12} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Inline Validation Alerts */}
                {nodeIssues.length > 0 && (
                  <div className="mx-3 mb-2.5 flex flex-col gap-1 rounded border border-error-border bg-error-soft/50 px-3 py-2 text-[12px] text-error-text">
                    {nodeIssues.map((issue, issueIdx) => (
                      <div key={`${issue.code}-${issueIdx}`} className="flex items-start gap-1.5 font-medium">
                        <AlertCircleIcon size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{issue.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Expanded Lesson Authoring Form */}
                {isExpanded && (
                  <div className="grid grid-cols-1 gap-4 border-t border-border-subtle bg-surface/60 p-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor={`lesson-title-${lesson.id}`}
                        className="mb-1 block text-[12px] font-bold text-ink"
                      >
                        {t('adminCourses.lessonTitleLabel') || 'Lesson Title'}
                      </label>
                      <input
                        id={`lesson-title-${lesson.id}`}
                        type="text"
                        value={lesson.title || ''}
                        onChange={(e) => handleUpdateLesson(idx, 'title', e.target.value)}
                        disabled={readOnly}
                        aria-invalid={Boolean(fieldErrors.title) || undefined}
                        aria-describedby={
                          fieldErrors.title ? `lesson-title-error-${lesson.id}` : undefined
                        }
                        className={fieldClass(Boolean(fieldErrors.title))}
                      />
                      <FieldError
                        id={`lesson-title-error-${lesson.id}`}
                        message={fieldErrors.title}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor={`lesson-type-${lesson.id}`}
                          className="mb-1 block text-[12px] font-bold text-ink"
                        >
                          {t('adminCourses.lessonTypeLabel') || 'Lesson Type'}
                        </label>
                        <select
                          id={`lesson-type-${lesson.id}`}
                          value={lesson.type || 'lesson'}
                          onChange={(e) => handleUpdateLesson(idx, 'type', e.target.value)}
                          disabled={readOnly}
                          aria-invalid={Boolean(fieldErrors.type) || undefined}
                          aria-describedby={
                            fieldErrors.type ? `lesson-type-error-${lesson.id}` : undefined
                          }
                          className={fieldClass(Boolean(fieldErrors.type))}
                        >
                          <option value="lesson">{t('courses.lessonLabel') || 'Lesson'}</option>
                          <option value="practice">{t('courses.practiceLabel') || 'Practice'}</option>
                          <option value="checkpoint">{t('courses.checkpointLabel') || 'Checkpoint'}</option>
                          <option value="review">{t('courses.reviewLabel') || 'Review'}</option>
                        </select>
                        <FieldError
                          id={`lesson-type-error-${lesson.id}`}
                          message={fieldErrors.type}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`lesson-difficulty-${lesson.id}`}
                          className="mb-1 block text-[12px] font-bold text-ink"
                        >
                          {t('adminCourses.levelLabel') || 'Difficulty'}
                        </label>
                        <select
                          id={`lesson-difficulty-${lesson.id}`}
                          value={lesson.difficulty || 'beginner'}
                          onChange={(e) => handleUpdateLesson(idx, 'difficulty', e.target.value)}
                          disabled={readOnly}
                          aria-invalid={Boolean(fieldErrors.difficulty) || undefined}
                          aria-describedby={
                            fieldErrors.difficulty
                              ? `lesson-difficulty-error-${lesson.id}`
                              : undefined
                          }
                          className={fieldClass(Boolean(fieldErrors.difficulty))}
                        >
                          <option value="beginner">{t('adminCourses.levelBeginner') || 'Beginner'}</option>
                          <option value="intermediate">{t('adminCourses.levelIntermediate') || 'Intermediate'}</option>
                          <option value="advanced">{t('adminCourses.levelAdvanced') || 'Advanced'}</option>
                        </select>
                        <FieldError
                          id={`lesson-difficulty-error-${lesson.id}`}
                          message={fieldErrors.difficulty}
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor={`lesson-keys-${lesson.id}`}
                        className="mb-1 block text-[12px] font-bold text-ink"
                      >
                        {t('adminCourses.keysIntroducedLabel') || 'Target / Introduced Keys (comma separated)'}
                      </label>
                      <input
                        id={`lesson-keys-${lesson.id}`}
                        type="text"
                        dir="ltr"
                        value={keysInputValue}
                        onChange={(e) => handleUpdateKeys(idx, e.target.value)}
                        disabled={readOnly}
                        placeholder="a, s, d, f"
                        aria-invalid={Boolean(fieldErrors.keysIntroduced) || undefined}
                        aria-describedby={`lesson-keys-help-${lesson.id}${
                          fieldErrors.keysIntroduced
                            ? ` lesson-keys-error-${lesson.id}`
                            : ''
                        }`}
                        className={fieldClass(Boolean(fieldErrors.keysIntroduced), 'font-mono')}
                      />
                      <FieldError
                        id={`lesson-keys-error-${lesson.id}`}
                        message={fieldErrors.keysIntroduced}
                      />
                      <p
                        id={`lesson-keys-help-${lesson.id}`}
                        className="mt-1 text-[11px] text-muted"
                      >
                        {t('adminCourses.keysIntroducedHelp') ||
                          'Separate single printable keys with commas (for example: a, s, d, f). Type \\, for a literal comma key and \\\\ for a backslash key.'}
                      </p>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label
                          htmlFor={`lesson-text-${lesson.id}`}
                          className="block text-[12px] font-bold text-ink"
                        >
                          {t('adminCourses.lessonTextLabel') || 'Lesson Typing Text'}
                        </label>
                        <span className="font-mono text-[11px] text-muted">
                          {(lesson.text || '').length} / 4000
                        </span>
                      </div>
                      <textarea
                        id={`lesson-text-${lesson.id}`}
                        dir="ltr"
                        lang="en"
                        rows={4}
                        maxLength={4000}
                        value={lesson.text || ''}
                        onChange={(e) => handleUpdateLesson(idx, 'text', e.target.value)}
                        disabled={readOnly}
                        placeholder={
                          t('adminCourses.lessonTextPlaceholder') ||
                          'Write the exact English typing passage learners will practice in this lesson...'
                        }
                        aria-invalid={Boolean(fieldErrors.text) || undefined}
                        aria-describedby={`lesson-text-help-${lesson.id}${
                          fieldErrors.text ? ` lesson-text-error-${lesson.id}` : ''
                        }`}
                        className={fieldClass(Boolean(fieldErrors.text), 'font-mono leading-relaxed')}
                      />
                      <FieldError
                        id={`lesson-text-error-${lesson.id}`}
                        message={fieldErrors.text}
                      />
                      <p
                        id={`lesson-text-help-${lesson.id}`}
                        className="mt-1 text-[11px] text-muted"
                      >
                        {t('adminCourses.lessonTextHint') ||
                          'Learners type this exact text directly in the lesson (never generated by LLM). Leave blank only if you want deterministic fallback text.'}
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor={`lesson-content-ref-${lesson.id}`}
                        className="mb-1 block text-[12px] font-bold text-ink"
                      >
                        {t('adminCourses.contentRefLabel') || 'Content / Fallback Reference'}
                      </label>
                      <input
                        id={`lesson-content-ref-${lesson.id}`}
                        type="text"
                        dir="ltr"
                        value={lesson.contentRef || ''}
                        onChange={(e) => handleUpdateLesson(idx, 'contentRef', e.target.value)}
                        disabled={readOnly}
                        placeholder="e.g. home-row-anchors"
                        aria-invalid={Boolean(fieldErrors.contentRef) || undefined}
                        aria-describedby={
                          fieldErrors.contentRef
                            ? `lesson-content-ref-error-${lesson.id}`
                            : undefined
                        }
                        className={fieldClass(Boolean(fieldErrors.contentRef), 'font-mono')}
                      />
                      <FieldError
                        id={`lesson-content-ref-error-${lesson.id}`}
                        message={fieldErrors.contentRef}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label
                          htmlFor={`lesson-acc-${lesson.id}`}
                          className="mb-1 block text-[12px] font-bold text-ink"
                        >
                          {t('courses.minAccuracy') || 'Min. Accuracy (%)'}
                        </label>
                        <input
                          id={`lesson-acc-${lesson.id}`}
                          type="number"
                          min="50"
                          max="100"
                          value={lesson.completionCriteria?.minAccuracy ?? 92}
                          onChange={(e) =>
                            handleUpdateCriteria(
                              idx,
                              'minAccuracy',
                              e.target.value === '' ? '' : Number(e.target.value),
                            )
                          }
                          disabled={readOnly}
                          aria-invalid={Boolean(fieldErrors.minAccuracy) || undefined}
                          aria-describedby={
                            fieldErrors.minAccuracy
                              ? `lesson-acc-error-${lesson.id}`
                              : undefined
                          }
                          className={fieldClass(Boolean(fieldErrors.minAccuracy), 'font-mono')}
                        />
                        <FieldError
                          id={`lesson-acc-error-${lesson.id}`}
                          message={fieldErrors.minAccuracy}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`lesson-wpm-${lesson.id}`}
                          className="mb-1 block text-[12px] font-bold text-ink"
                        >
                          {t('courses.targetWpm') || 'Target Speed (WPM)'}
                        </label>
                        <input
                          id={`lesson-wpm-${lesson.id}`}
                          type="number"
                          min="0"
                          max="250"
                          value={lesson.completionCriteria?.targetWpm ?? 20}
                          onChange={(e) =>
                            handleUpdateCriteria(
                              idx,
                              'targetWpm',
                              e.target.value === '' ? '' : Number(e.target.value),
                            )
                          }
                          disabled={readOnly}
                          aria-invalid={Boolean(fieldErrors.targetWpm) || undefined}
                          aria-describedby={
                            fieldErrors.targetWpm
                              ? `lesson-wpm-error-${lesson.id}`
                              : undefined
                          }
                          className={fieldClass(Boolean(fieldErrors.targetWpm), 'font-mono')}
                        />
                        <FieldError
                          id={`lesson-wpm-error-${lesson.id}`}
                          message={fieldErrors.targetWpm}
                        />
                      </div>
                    </div>

                    {/* Lesson Prerequisites Selector */}
                    <div className="sm:col-span-2">
                      <span className="mb-1.5 block text-[12px] font-bold text-ink">
                        {t('adminCourses.lessonPrerequisitesLabel') || 'Lesson Prerequisites (Same-Version DAG)'}
                      </span>
                      {availablePrereqs.length === 0 ? (
                        <p className="text-[12px] text-muted">
                          {t('adminCourses.noOtherLessons') || 'No other lessons in this course yet.'}
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {availablePrereqs.map((candidate) => {
                            const checked = prereqs.includes(candidate.id);
                            return (
                              <label
                                key={candidate.id}
                                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-control border px-2.5 py-1 text-[12px] transition-colors ${
                                  checked
                                    ? 'border-action-primary bg-action-soft font-bold text-action-primary'
                                    : 'border-border-subtle bg-surface text-muted hover:text-ink'
                                } ${readOnly ? 'cursor-not-allowed opacity-70' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={readOnly}
                                  onChange={() => handleTogglePrerequisite(idx, candidate.id)}
                                  className="accent-action-primary"
                                />
                                <span>{candidate.title}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
