/**
 * Unit tests for admin course form validation and introduced-key parsing.
 * Verifies typed input is preserved while invalid, empty, and duplicate tokens
 * produce field-level messages without mutating unsaved form data.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterVisibleUnitErrors,
  formatIntroducedKeysForInput,
  formatIntroducedKeysIssues,
  parseIntroducedKeysInput,
  prepareCourseForSave,
  validateAdminCourseForm,
} from '../../src/features/admin/courses/courseFormValidation.js';
import en from '../../src/i18n/dictionaries/en.json' with { type: 'json' };
import ar from '../../src/i18n/dictionaries/ar.json' with { type: 'json' };

function translateFrom(dictionary) {
  return (key, params = {}) => {
    const value = key
      .split('.')
      .reduce((current, part) => current?.[part], dictionary);
    if (typeof value !== 'string') {
      return key;
    }
    return value.replace(/\{(\w+)\}/g, (match, name) =>
      Object.hasOwn(params, name) ? String(params[name]) : match,
    );
  };
}

const t = translateFrom(en);

function validCourse(overrides = {}) {
  return {
    title: 'Valid Course',
    slug: 'valid-course',
    versionLabel: 'v1.0.0-draft',
    description: 'A valid course draft.',
    level: 'intermediate',
    topic: 'code_prose',
    estimatedHours: 3.5,
    keyFocus: 'Home row and symbols',
    prerequisites: ['Foundations'],
    objectives: ['Type accurately'],
    units: [
      {
        id: 'u1',
        unitIndex: 1,
        title: 'Unit One',
        description: 'Unit summary',
        lessons: [
          {
            id: 'l1',
            lessonIndex: 1,
            title: 'Lesson One',
            type: 'lesson',
            difficulty: 'beginner',
            keysIntroduced: ['a', 's'],
            keysIntroducedInput: 'a, s',
            contentRef: 'home-row',
            prerequisites: [],
            completionCriteria: { minAccuracy: 95, targetWpm: 25 },
          },
        ],
      },
    ],
    ...overrides,
  };
}

test('introduced-key parser accepts comma-separated single characters and escapes', () => {
  assert.deepEqual(parseIntroducedKeysInput('a, s, d, f').keys, [
    'a',
    's',
    'd',
    'f',
  ]);

  const escaped = ['\\,', '\\\\'].join(', ');
  const parsedEscaped = parseIntroducedKeysInput(escaped);
  assert.deepEqual(parsedEscaped.keys, [',', '\\']);
  assert.deepEqual(parsedEscaped.issues, []);
  assert.equal(formatIntroducedKeysForInput([',', '\\', 'a']), '\\,, \\\\, a');
  assert.deepEqual(
    parseIntroducedKeysInput(formatIntroducedKeysForInput([',', '\\', 'a']))
      .keys,
    [',', '\\', 'a'],
  );
});

test('introduced-key parser reports invalid, empty, duplicate, and trailing-separator issues', () => {
  const trailing = parseIntroducedKeysInput('a, s, ', {
    allowTrailingSeparator: true,
  });
  assert.deepEqual(trailing.keys, ['a', 's']);
  assert.deepEqual(trailing.issues, []);

  const strictTrailing = parseIntroducedKeysInput('a, s, ');
  assert.deepEqual(strictTrailing.keys, ['a', 's']);
  assert.deepEqual(strictTrailing.issues, [{ code: 'empty' }]);

  const leading = parseIntroducedKeysInput(', a');
  assert.deepEqual(leading.keys, ['a']);
  assert.deepEqual(leading.issues, [{ code: 'empty' }]);

  const multiCharacter = parseIntroducedKeysInput('ab, c');
  assert.deepEqual(multiCharacter.keys, ['c']);
  assert.deepEqual(multiCharacter.issues, [{ code: 'invalid', token: 'ab' }]);

  const duplicate = parseIntroducedKeysInput('a, a, b');
  assert.deepEqual(duplicate.keys, ['a', 'b']);
  assert.deepEqual(duplicate.issues, [{ code: 'duplicate', token: 'a' }]);

  const issueMessage = formatIntroducedKeysIssues(
    [...strictTrailing.issues, ...multiCharacter.issues, ...duplicate.issues],
    t,
  );
  assert.match(issueMessage, /Remove empty key tokens/);
  assert.match(issueMessage, /single printable English character/);
  assert.match(issueMessage, /Duplicate introduced key/);
});

test('valid admin course form has no field or nested validation errors', () => {
  const result = validateAdminCourseForm(validCourse(), t);
  assert.deepEqual(result, { valid: true, errors: {}, unitErrors: {} });
});

test('admin course form validates metadata fields without changing input', () => {
  const invalidCourse = validCourse({
    title: '   ',
    slug: 'Invalid Slug!',
    versionLabel: 'not-a-version',
    description: 'x'.repeat(2001),
    level: 'expert',
    topic: 'other',
    estimatedHours: 0,
    keyFocus: '',
    prerequisites: ['Foundations', '   '],
    objectives: [''],
  });
  const snapshot = JSON.stringify(invalidCourse);
  const result = validateAdminCourseForm(invalidCourse, t);

  assert.equal(result.valid, false);
  for (const field of [
    'title',
    'slug',
    'versionLabel',
    'description',
    'level',
    'topic',
    'estimatedHours',
    'keyFocus',
    'prerequisites',
    'objectives',
  ]) {
    assert.equal(typeof result.errors[field], 'string', `missing ${field} error`);
  }
  assert.equal(JSON.stringify(invalidCourse), snapshot);
});

test('admin course form validates unit and lesson fields and nested messages', () => {
  const invalidCourse = validCourse({
    units: [
      {
        id: 'u1',
        unitIndex: 1,
        title: '',
        description: '',
        lessons: [
          {
            id: 'l1',
            lessonIndex: 1,
            title: '',
            type: 'drill',
            difficulty: 'expert',
            keysIntroducedInput: 'ab, c, c, ',
            contentRef: 'Invalid Ref!',
            completionCriteria: { minAccuracy: 40, targetWpm: 300 },
            prerequisites: [],
          },
        ],
      },
    ],
  });
  const result = validateAdminCourseForm(invalidCourse, t);
  const unitErrors = result.unitErrors.u1;
  const lessonErrors = unitErrors.lessons.l1;

  assert.equal(typeof unitErrors.title, 'string');
  for (const field of [
    'title',
    'type',
    'difficulty',
    'keysIntroduced',
    'contentRef',
    'minAccuracy',
    'targetWpm',
  ]) {
    assert.equal(typeof lessonErrors[field], 'string', `missing ${field} error`);
  }

  assert.deepEqual(result.errors, {});
  const visibleMetasOnly = filterVisibleUnitErrors(result.unitErrors, {
    touchedUnits: { 'u1::title': true },
    touchedLessons: { 'l1::contentRef': true },
  });
  assert.equal(typeof visibleMetasOnly.u1.title, 'string');
  assert.equal(visibleMetasOnly.u1.description, undefined);
  assert.equal(typeof visibleMetasOnly.u1.lessons.l1.contentRef, 'string');
  assert.equal(visibleMetasOnly.u1.lessons.l1.title, undefined);
});

test('live keys validation allows a trailing separator while save validation blocks it', () => {
  const course = validCourse({
    units: [
      {
        id: 'u1',
        title: 'Unit One',
        lessons: [
          {
            id: 'l1',
            title: 'Lesson One',
            type: 'lesson',
            difficulty: 'beginner',
            keysIntroducedInput: 'a, ',
            contentRef: '',
            completionCriteria: { minAccuracy: 95, targetWpm: 25 },
          },
        ],
      },
    ],
  });

  const live = validateAdminCourseForm(course, t, {
    allowTrailingKeysSeparator: true,
  });
  assert.equal(live.valid, true);

  const onSave = validateAdminCourseForm(course, t);
  assert.equal(onSave.valid, false);
  assert.match(
    onSave.unitErrors.u1.lessons.l1.keysIntroduced,
    /Remove empty key tokens/,
  );
  assert.equal(course.units[0].lessons[0].keysIntroducedInput, 'a, ');
});

test('prepareCourseForSave strips helper input and syncs parsed keys without mutating draft', () => {
  const course = validCourse({
    units: [
      {
        id: 'u1',
        title: 'Unit One',
        lessons: [
          {
            id: 'l1',
            title: 'Lesson One',
            keysIntroducedInput: 'a, s, a',
            keysIntroduced: [],
          },
        ],
      },
    ],
  });
  const snapshot = JSON.stringify(course);
  const payload = prepareCourseForSave(course);
  const lesson = payload.units[0].lessons[0];

  assert.equal(Object.hasOwn(lesson, 'keysIntroducedInput'), false);
  assert.deepEqual(lesson.keysIntroduced, ['a', 's']);
  assert.equal(JSON.stringify(course), snapshot);
});

test('all validation translation keys exist in English and Arabic dictionaries', () => {
  const keys = [
    'keysIntroducedHelp',
    'validationTitleRequired',
    'validationTitleTooLong',
    'validationSlugRequired',
    'validationSlugTooLong',
    'validationSlugInvalid',
    'validationVersionRequired',
    'validationVersionTooLong',
    'validationVersionInvalid',
    'validationDescriptionTooLong',
    'validationLevelInvalid',
    'validationTopicInvalid',
    'validationHoursInvalid',
    'validationKeyFocusRequired',
    'validationKeyFocusTooLong',
    'validationObjectivesRequired',
    'validationObjectivesBlank',
    'validationPrerequisitesBlank',
    'validationUnitTitleRequired',
    'validationLessonTitleRequired',
    'validationLessonTypeInvalid',
    'validationLessonDifficultyInvalid',
    'validationKeysEmpty',
    'validationKeysInvalid',
    'validationKeysDuplicate',
    'validationContentRefInvalid',
    'validationContentRefTooLong',
    'validationAccuracyInvalid',
    'validationTargetWpmInvalid',
    'conflictMessage',
    'conflictRevisionDetail',
    'conflictExpectedRevision',
    'scenarioWarningTitle',
    'scenarioWarningConflict',
    'scenarioWarningServerError',
    'scenarioWarningGeneral',
    'resetScenario',
  ];
  for (const key of keys) {
    assert.equal(typeof en.adminCourses[key], 'string', `en missing ${key}`);
    assert.equal(typeof ar.adminCourses[key], 'string', `ar missing ${key}`);
  }
});
