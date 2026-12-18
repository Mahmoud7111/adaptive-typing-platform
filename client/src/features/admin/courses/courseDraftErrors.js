/**
 * Classifies failed admin course-draft saves for the course editor UI.
 * Only a real stale-edit conflict opens the SYS-62 recovery banner; other
 * failures, such as a duplicate slug on a new draft, remain ordinary errors
 * while the unsaved form values stay intact in the editor.
 */

/**
 * Resolve a localized, allowlisted message for an API or local save error.
 * Falls back to an arbitrary safe Error message, then the generic save error.
 */
function resolveErrorMessage(error, translate) {
  const messageKey = typeof error?.messageKey === 'string' ? error.messageKey : '';
  const translated = messageKey ? translate(messageKey) : '';
  if (translated && translated !== messageKey) {
    return translated;
  }
  if (typeof error?.message === 'string' && error.message.trim()) {
    return error.message;
  }
  return translate('adminCourses.saveDraftFailed');
}

/**
 * Return editor feedback instructions for a failed draft save.
 *
 * @param {unknown} error Error thrown by the save mutation or API boundary.
 * @param {(key: string) => string} translate Dictionary lookup from useTranslation.
 * @returns {{ kind: 'conflict', message: string }
 *   | { kind: 'field', field: 'slug', message: string }
 *   | { kind: 'general', message: string }}
 */
export function classifyCourseDraftSaveError(error, translate) {
  const message = resolveErrorMessage(error, translate);

  if (error?.code === 'STALE_EDIT_CONFLICT') {
    return { kind: 'conflict', message };
  }

  if (error?.code === 'SLUG_EXISTS') {
    return { kind: 'field', field: 'slug', message };
  }

  return { kind: 'general', message };
}
