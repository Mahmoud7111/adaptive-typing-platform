/**
 * Pure form validation and introduced-key parsing for the admin course editor.
 *
 * The key input must preserve exactly what the administrator types (including
 * commas and multi-character tokens) while the saved lesson receives parsed
 * single-character keys. Validation returns field-specific messages without
 * mutating the edited form values so invalid drafts are never silently changed.
 */

const SLUG_PATTERN = /^[a-z0-9-]+$/;
const VERSION_LABEL_PATTERN =
  /^v?\d+(?:\.\d+){0,2}(?:-[a-z0-9]+(?:[.-][a-z0-9]+)*)?$/i;
const CONTENT_REF_PATTERN = /^[a-z0-9_-]+$/;
const LESSON_TYPES = new Set(['lesson', 'practice', 'checkpoint', 'review']);
const COURSE_LEVELS = new Set(['beginner', 'intermediate', 'advanced']);
const COURSE_TOPICS = new Set([
  'foundations',
  'speed',
  'numbers_symbols',
  'code_prose',
]);

const MAX_SLUG_LENGTH = 80;
const MAX_TITLE_LENGTH = 160;
const MAX_VERSION_LABEL_LENGTH = 40;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_KEY_FOCUS_LENGTH = 200;
const MAX_CONTENT_REF_LENGTH = 120;
const MIN_ACCURACY = 50;
const MAX_ACCURACY = 100;
const MIN_TARGET_WPM = 0;
const MAX_TARGET_WPM = 250;

/**
 * Resolve a localized validation message, falling back to readable English
 * when a dictionary key is missing (for example in isolated unit tests).
 */
function message(translate, key, fallback, params = {}) {
  const translated =
    typeof translate === 'function' ? translate(key, params) : '';
  if (typeof translated === 'string' && translated && translated !== key) {
    return translated;
  }
  return fallback.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

/** Return true when value is one printable ASCII key character (space through tilde). */
export function isPrintableKeyCharacter(value) {
  return (
    typeof value === 'string' &&
    value.length === 1 &&
    value >= ' ' &&
    value <= '~'
  );
}

/**
 * Format persisted key characters for display in the comma-separated input.
 * A literal comma key is escaped as `\,` and a literal backslash key as `\\`
 * so existing lessons can round-trip through the editable text safely.
 */
export function formatIntroducedKeysForInput(keys = []) {
  if (!Array.isArray(keys)) {
    return '';
  }
  return keys
    .map((key) => {
      const text = typeof key === 'string' ? key : String(key ?? '');
      if (text === ',') {
        return '\\,';
      }
      if (text === '\\') {
        return '\\\\';
      }
      return text;
    })
    .join(', ');
}

/**
 * Parse raw comma-separated key text into single printable characters.
 *
 * `\,` represents a literal comma key and `\\` represents a literal backslash
 * key. Empty, invalid, and duplicate tokens are reported as issues while valid
 * unique keys are returned in input order.
 *
 * @param {unknown} rawInput Text currently shown in the keys input.
 * @param {object} [options={}]
 * @param {boolean} [options.allowTrailingSeparator=false] Ignore one empty token
 *   after a trailing comma while the admin is still typing the next key.
 * @returns {{ keys: string[], tokens: string[], issues: Array<{ code: 'empty' | 'invalid' | 'duplicate', token?: string }> }}
 */
export function parseIntroducedKeysInput(
  rawInput,
  { allowTrailingSeparator = false } = {},
) {
  const raw = typeof rawInput === 'string' ? rawInput : '';
  const tokens = [];
  let buffer = '';

  for (let index = 0; index < raw.length; index += 1) {
    const character = raw[index];
    if (
      character === '\\' &&
      (raw[index + 1] === ',' || raw[index + 1] === '\\')
    ) {
      buffer += raw[index + 1];
      index += 1;
      continue;
    }
    if (character === ',') {
      tokens.push(buffer);
      buffer = '';
      continue;
    }
    buffer += character;
  }
  tokens.push(buffer);

  const trimmedTokens = tokens.map((token) => token.trim());
  const keys = [];
  const issues = [];
  const seen = new Set();
  const emptyInput = raw.trim() === '';

  trimmedTokens.forEach((token, index) => {
    const isLastToken = index === trimmedTokens.length - 1;
    if (token === '') {
      if (emptyInput) {
        return;
      }
      if (
        allowTrailingSeparator &&
        isLastToken &&
        trimmedTokens.length > 1
      ) {
        return;
      }
      issues.push({ code: 'empty' });
      return;
    }

    if (!isPrintableKeyCharacter(token)) {
      issues.push({ code: 'invalid', token });
      return;
    }

    if (seen.has(token)) {
      issues.push({ code: 'duplicate', token });
      return;
    }

    seen.add(token);
    keys.push(token);
  });

  return { keys, tokens: trimmedTokens, issues };
}

/**
 * Turn key parser issues into one readable localized validation message.
 *
 * @param {Array<{ code: string, token?: string }>} issues Parser issues.
 * @param {(key: string, params?: object) => string} translate Dictionary lookup.
 * @returns {string | null}
 */
export function formatIntroducedKeysIssues(issues = [], translate) {
  if (!Array.isArray(issues) || issues.length === 0) {
    return null;
  }

  const messages = new Set();
  for (const issue of issues) {
    if (issue.code === 'empty') {
      messages.add(
        message(
          translate,
          'adminCourses.validationKeysEmpty',
          'Remove empty key tokens (extra, leading, or trailing commas).',
        ),
      );
    } else if (issue.code === 'invalid') {
      messages.add(
        message(
          translate,
          'adminCourses.validationKeysInvalid',
          'Each key must be a single printable English character; {token} is not valid.',
          { token: JSON.stringify(issue.token ?? '') },
        ),
      );
    } else if (issue.code === 'duplicate') {
      messages.add(
        message(
          translate,
          'adminCourses.validationKeysDuplicate',
          'Duplicate introduced key {token}. Remove the repeated key.',
          { token: JSON.stringify(issue.token ?? '') },
        ),
      );
    }
  }
  return messages.size > 0 ? [...messages].join(' ') : null;
}

/** True when text has at least one non-whitespace character. */
function hasVisibleText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Stable UI error key for a unit, preferring its persisted/generated ID. */
export function getUnitErrorKey(unit, index = 0) {
  return unit?.id ? String(unit.id) : `unit-index-${index}`;
}

/** Stable UI error key for a lesson, preferring its persisted/generated ID. */
export function getLessonErrorKey(lesson, index = 0) {
  return lesson?.id ? String(lesson.id) : `lesson-index-${index}`;
}

/**
 * Validate every editable course, unit, and lesson field before saving a draft.
 *
 * @param {object} course Current draft form state.
 * @param {(key: string, params?: object) => string} translate Dictionary lookup.
 * @param {object} [options={}]
 * @param {boolean} [options.allowTrailingKeysSeparator=false] Use true for live
 *   typing validation so a just-typed trailing comma is not flagged yet; use
 *   false on save so incomplete/empty tokens block the save.
 * @returns {{ valid: boolean, errors: Record<string, string>, unitErrors: Record<string, object> }}
 */
export function validateAdminCourseForm(
  course,
  translate,
  { allowTrailingKeysSeparator = false } = {},
) {
  const values = course && typeof course === 'object' ? course : {};
  const errors = {};

  const title = typeof values.title === 'string' ? values.title.trim() : '';
  if (!title) {
    errors.title = message(
      translate,
      'adminCourses.validationTitleRequired',
      'Course title is required.',
    );
  } else if (title.length > MAX_TITLE_LENGTH) {
    errors.title = message(
      translate,
      'adminCourses.validationTitleTooLong',
      'Course title must be 160 characters or fewer.',
    );
  }

  const slug = typeof values.slug === 'string' ? values.slug.trim() : '';
  if (!slug) {
    errors.slug = message(
      translate,
      'adminCourses.validationSlugRequired',
      'URL slug is required.',
    );
  } else if (slug.length > MAX_SLUG_LENGTH) {
    errors.slug = message(
      translate,
      'adminCourses.validationSlugTooLong',
      'URL slug must be 80 characters or fewer.',
    );
  } else if (!SLUG_PATTERN.test(slug)) {
    errors.slug = message(
      translate,
      'adminCourses.validationSlugInvalid',
      'Slug must use lowercase letters, numbers, and hyphens only.',
    );
  }

  const versionLabel =
    typeof values.versionLabel === 'string' ? values.versionLabel.trim() : '';
  if (!versionLabel) {
    errors.versionLabel = message(
      translate,
      'adminCourses.validationVersionRequired',
      'Version label is required.',
    );
  } else if (versionLabel.length > MAX_VERSION_LABEL_LENGTH) {
    errors.versionLabel = message(
      translate,
      'adminCourses.validationVersionTooLong',
      'Version label must be 40 characters or fewer.',
    );
  } else if (!VERSION_LABEL_PATTERN.test(versionLabel)) {
    errors.versionLabel = message(
      translate,
      'adminCourses.validationVersionInvalid',
      'Use a semantic version label such as v1.0.0 or v1.0.0-draft.',
    );
  }

  if (
    typeof values.description === 'string' &&
    values.description.length > MAX_DESCRIPTION_LENGTH
  ) {
    errors.description = message(
      translate,
      'adminCourses.validationDescriptionTooLong',
      'Description must be 2000 characters or fewer.',
    );
  }

  if (!COURSE_LEVELS.has(values.level)) {
    errors.level = message(
      translate,
      'adminCourses.validationLevelInvalid',
      'Choose a valid difficulty level.',
    );
  }

  if (!COURSE_TOPICS.has(values.topic)) {
    errors.topic = message(
      translate,
      'adminCourses.validationTopicInvalid',
      'Choose a valid curriculum topic.',
    );
  }

  const estimatedHours = values.estimatedHours;
  if (
    typeof estimatedHours !== 'number' ||
    !Number.isFinite(estimatedHours) ||
    estimatedHours <= 0
  ) {
    errors.estimatedHours = message(
      translate,
      'adminCourses.validationHoursInvalid',
      'Enter a positive number of estimated hours.',
    );
  }

  const keyFocus =
    typeof values.keyFocus === 'string' ? values.keyFocus.trim() : '';
  if (!keyFocus) {
    errors.keyFocus = message(
      translate,
      'adminCourses.validationKeyFocusRequired',
      'Key focus group is required.',
    );
  } else if (keyFocus.length > MAX_KEY_FOCUS_LENGTH) {
    errors.keyFocus = message(
      translate,
      'adminCourses.validationKeyFocusTooLong',
      'Key focus group must be 200 characters or fewer.',
    );
  }

  const objectives = Array.isArray(values.objectives) ? values.objectives : [];
  if (objectives.length === 0) {
    errors.objectives = message(
      translate,
      'adminCourses.validationObjectivesRequired',
      'Add at least one learning objective.',
    );
  } else if (objectives.some((objective) => !hasVisibleText(objective))) {
    errors.objectives = message(
      translate,
      'adminCourses.validationObjectivesBlank',
      'Learning objectives cannot be blank.',
    );
  }

  const prerequisites = Array.isArray(values.prerequisites)
    ? values.prerequisites
    : [];
  if (prerequisites.some((prerequisite) => !hasVisibleText(prerequisite))) {
    errors.prerequisites = message(
      translate,
      'adminCourses.validationPrerequisitesBlank',
      'Prerequisites cannot be blank. Remove empty rows or add text.',
    );
  }

  const units = Array.isArray(values.units) ? values.units : [];
  const unitErrors = {};

  units.forEach((unit, unitIndex) => {
    const unitValues = unit && typeof unit === 'object' ? unit : {};
    const unitKey = getUnitErrorKey(unitValues, unitIndex);
    const unitFieldErrors = {};

    if (!hasVisibleText(unitValues.title)) {
      unitFieldErrors.title = message(
        translate,
        'adminCourses.validationUnitTitleRequired',
        'Unit title is required.',
      );
    }

    const lessons = Array.isArray(unitValues.lessons) ? unitValues.lessons : [];
    const lessonErrorMap = {};

    lessons.forEach((lesson, lessonIndex) => {
      const lessonValues = lesson && typeof lesson === 'object' ? lesson : {};
      const lessonKey = getLessonErrorKey(lessonValues, lessonIndex);
      const lessonFieldErrors = {};

      if (!hasVisibleText(lessonValues.title)) {
        lessonFieldErrors.title = message(
          translate,
          'adminCourses.validationLessonTitleRequired',
          'Lesson title is required.',
        );
      }

      if (!LESSON_TYPES.has(lessonValues.type ?? 'lesson')) {
        lessonFieldErrors.type = message(
          translate,
          'adminCourses.validationLessonTypeInvalid',
          'Choose a valid lesson type.',
        );
      }

      if (!COURSE_LEVELS.has(lessonValues.difficulty ?? 'beginner')) {
        lessonFieldErrors.difficulty = message(
          translate,
          'adminCourses.validationLessonDifficultyInvalid',
          'Choose a valid difficulty level.',
        );
      }

      const rawKeys =
        typeof lessonValues.keysIntroducedInput === 'string'
          ? lessonValues.keysIntroducedInput
          : formatIntroducedKeysForInput(
              Array.isArray(lessonValues.keysIntroduced)
                ? lessonValues.keysIntroduced
                : [],
            );
      const parsedKeys = parseIntroducedKeysInput(rawKeys, {
        allowTrailingSeparator: allowTrailingKeysSeparator,
      });
      const keysMessage = formatIntroducedKeysIssues(
        parsedKeys.issues,
        translate,
      );
      if (keysMessage) {
        lessonFieldErrors.keysIntroduced = keysMessage;
      }

      if (
        lessonValues.contentRef !== undefined &&
        lessonValues.contentRef !== null
      ) {
        if (typeof lessonValues.contentRef !== 'string') {
          lessonFieldErrors.contentRef = message(
            translate,
            'adminCourses.validationContentRefInvalid',
            'Use lowercase letters, numbers, hyphens, or underscores for the content reference.',
          );
        } else if (lessonValues.contentRef !== '') {
          if (lessonValues.contentRef.length > MAX_CONTENT_REF_LENGTH) {
            lessonFieldErrors.contentRef = message(
              translate,
              'adminCourses.validationContentRefTooLong',
              'Content reference must be 120 characters or fewer.',
            );
          } else if (!CONTENT_REF_PATTERN.test(lessonValues.contentRef)) {
            lessonFieldErrors.contentRef = message(
              translate,
              'adminCourses.validationContentRefInvalid',
              'Use lowercase letters, numbers, hyphens, or underscores for the content reference.',
            );
          }
        }
      }

      const criteria = lessonValues.completionCriteria;
      if (criteria && typeof criteria === 'object') {
        if (criteria.minAccuracy !== undefined) {
          if (
            typeof criteria.minAccuracy !== 'number' ||
            !Number.isFinite(criteria.minAccuracy) ||
            criteria.minAccuracy < MIN_ACCURACY ||
            criteria.minAccuracy > MAX_ACCURACY
          ) {
            lessonFieldErrors.minAccuracy = message(
              translate,
              'adminCourses.validationAccuracyInvalid',
              'Enter an accuracy percentage between 50 and 100.',
            );
          }
        }

        if (criteria.targetWpm !== undefined) {
          if (
            typeof criteria.targetWpm !== 'number' ||
            !Number.isFinite(criteria.targetWpm) ||
            criteria.targetWpm < MIN_TARGET_WPM ||
            criteria.targetWpm > MAX_TARGET_WPM
          ) {
            lessonFieldErrors.targetWpm = message(
              translate,
              'adminCourses.validationTargetWpmInvalid',
              'Enter a target speed between 0 and 250 WPM.',
            );
          }
        }
      }

      if (Object.keys(lessonFieldErrors).length > 0) {
        lessonErrorMap[lessonKey] = lessonFieldErrors;
      }
    });

    if (Object.keys(lessonErrorMap).length > 0) {
      unitFieldErrors.lessons = lessonErrorMap;
    }
    if (Object.keys(unitFieldErrors).length > 0) {
      unitErrors[unitKey] = unitFieldErrors;
    }
  });

  return {
    valid: Object.keys(errors).length === 0 && Object.keys(unitErrors).length === 0,
    errors,
    unitErrors,
  };
}

/**
 * Keep only nested unit/lesson errors that the administrator has already
 * touched, unless a save was attempted (then every live error is shown).
 *
 * @param {Record<string, object>} unitErrors Live validator output.
 * @param {object} [options={}]
 * @param {boolean} [options.showAll=false]
 * @param {Record<string, boolean>} [options.touchedUnits={}] Keys `${unitKey}::${field}`.
 * @param {Record<string, boolean>} [options.touchedLessons={}] Keys `${lessonKey}::${field}`.
 * @returns {Record<string, object>}
 */
export function filterVisibleUnitErrors(
  unitErrors = {},
  { showAll = false, touchedUnits = {}, touchedLessons = {} } = {},
) {
  const visible = {};

  for (const [unitKey, unitError] of Object.entries(unitErrors || {})) {
    const unitOutput = {};

    for (const [field, fieldMessage] of Object.entries(unitError || {})) {
      if (field === 'lessons' || !fieldMessage) {
        continue;
      }
      if (showAll || touchedUnits[`${unitKey}::${field}`]) {
        unitOutput[field] = fieldMessage;
      }
    }

    const lessonOutput = {};
    for (const [lessonKey, lessonError] of Object.entries(unitError?.lessons || {})) {
      for (const [field, fieldMessage] of Object.entries(lessonError || {})) {
        if (!fieldMessage) {
          continue;
        }
        if (showAll || touchedLessons[`${lessonKey}::${field}`]) {
          if (!lessonOutput[lessonKey]) {
            lessonOutput[lessonKey] = {};
          }
          lessonOutput[lessonKey][field] = fieldMessage;
        }
      }
    }

    if (Object.keys(lessonOutput).length > 0) {
      unitOutput.lessons = lessonOutput;
    }
    if (Object.keys(unitOutput).length > 0) {
      visible[unitKey] = unitOutput;
    }
  }

  return visible;
}

/**
 * Build a copy of the form state for persistence, removing the raw keys input
 * helper field and syncing parsed keys from the edited text.
 */
export function prepareCourseForSave(course) {
  const units = Array.isArray(course?.units) ? course.units : [];
  return {
    ...course,
    units: units.map((unit) => ({
      ...unit,
      lessons: (Array.isArray(unit?.lessons) ? unit.lessons : []).map(
        (lesson) => {
          const { keysIntroducedInput, ...persistedLesson } = lesson || {};
          if (typeof keysIntroducedInput === 'string') {
            return {
              ...persistedLesson,
              keysIntroduced: parseIntroducedKeysInput(
                keysIntroducedInput,
              ).keys,
            };
          }
          return persistedLesson;
        },
      ),
    })),
  };
}

/**
 * Flatten nested unit/lesson errors into labels for the editor summary banner.
 *
 * @param {Record<string, object>} unitErrors Nested errors keyed by unit/lesson.
 * @param {Array<object>} units Current units in the form.
 * @returns {Array<{ path: string, field: string, message: string }>}
 */
export function listNestedValidationErrors(unitErrors = {}, units = []) {
  const entries = [];
  const unitList = Array.isArray(units) ? units : [];

  unitList.forEach((unit, unitIndex) => {
    const unitValues = unit && typeof unit === 'object' ? unit : {};
    const unitError = unitErrors?.[getUnitErrorKey(unitValues, unitIndex)];
    if (!unitError) {
      return;
    }

    const unitLabel = hasVisibleText(unitValues.title)
      ? unitValues.title.trim()
      : `Unit ${unitIndex + 1}`;

    for (const [field, fieldMessage] of Object.entries(unitError)) {
      if (field === 'lessons' || !fieldMessage) {
        continue;
      }
      entries.push({ path: unitLabel, field, message: fieldMessage });
    }

    const lessons = Array.isArray(unitValues.lessons)
      ? unitValues.lessons
      : [];
    for (const [lessonKey, lessonError] of Object.entries(
      unitError.lessons || {},
    )) {
      const lessonIndex = lessons.findIndex(
        (lesson, index) => getLessonErrorKey(lesson, index) === lessonKey,
      );
      const lessonValues = lessonIndex >= 0 ? lessons[lessonIndex] : null;
      const lessonLabel = hasVisibleText(lessonValues?.title)
        ? lessonValues.title.trim()
        : `Lesson ${lessonIndex >= 0 ? lessonIndex + 1 : ''}`.trim();

      for (const [field, fieldMessage] of Object.entries(lessonError || {})) {
        if (!fieldMessage) {
          continue;
        }
        entries.push({
          path: `${unitLabel} / ${lessonLabel}`,
          field,
          message: fieldMessage,
        });
      }
    }
  });

  return entries;
}
