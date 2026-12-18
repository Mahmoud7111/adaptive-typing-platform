import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  adminCourseDetailSchema,
  adminCourseListResponseSchema,
  adminCourseMetadataSchema,
  adminUnitAuthoringSchema,
  adminLessonAuthoringSchema,
  validateCourseGraph,
} from '@typeflow/shared';
import { mockAdminCourses } from '../../../client/src/mocks/courses.js';
import {
  fetchAdminCourses,
  fetchAdminCourseById,
  saveAdminCourseDraft,
  createSuccessorDraft,
  archiveCourse,
  validateAdminCourse,
  publishAdminCourse,
  setAdminCourseScenario,
  resetAdminCourseFixtureState,
} from '../../../client/src/api/adminCourses.js';
import { queryKeys } from '../../../client/src/lib/queryKeys.js';
import { classifyCourseDraftSaveError } from '../../../client/src/features/admin/courses/courseDraftErrors.js';
import en from '../../../client/src/i18n/dictionaries/en.json' with { type: 'json' };
import ar from '../../../client/src/i18n/dictionaries/ar.json' with { type: 'json' };

// Fixture fallbacks below only run when the API cannot be reached. Force network
// failures so a live local API on port 5000 cannot turn them into real HTTP errors.
const originalFetch = globalThis.fetch;

before(() => {
  globalThis.fetch = async () => {
    throw new TypeError('fetch failed');
  };
});

after(() => {
  globalThis.fetch = originalFetch;
});

test('admin course schemas validate mockAdminCourses, metadata, and ordered units (SYS-58, SYS-62)', () => {
  assert.ok(mockAdminCourses.length > 0, 'mockAdminCourses must not be empty');

  // Verify list summary schema
  const summaries = mockAdminCourses.map((c) => ({
    id: c.id,
    versionId: c.versionId,
    versionLabel: c.versionLabel || 'v1.0.0',
    slug: c.slug,
    title: c.title,
    description: c.description || '',
    level: c.level,
    topic: c.topic,
    status: c.status,
    estimatedHours: c.estimatedHours,
    keyFocus: c.keyFocus,
    prerequisites: c.prerequisites || [],
    objectives: c.objectives || [],
    revision: c.revision || 1,
    updatedAt: c.updatedAt,
    author: c.author,
    totalUnits: c.units ? c.units.length : (c.totalUnits || 0),
    totalLessons: c.units
      ? c.units.reduce((acc, u) => acc + (u.lessons?.length || u.lessonCount || 0), 0)
      : (c.totalLessons || 0),
  }));

  const listParsed = adminCourseListResponseSchema.safeParse({ courses: summaries });
  assert.equal(listParsed.success, true, 'Admin course list must match adminCourseListResponseSchema');

  // Verify detailed schema on each course draft/version
  for (const course of mockAdminCourses) {
    const metaParsed = adminCourseMetadataSchema.safeParse(course);
    assert.equal(
      metaParsed.success,
      true,
      `Course ${course.id} must match adminCourseMetadataSchema`,
    );

    const detailParsed = adminCourseDetailSchema.safeParse(course);
    assert.equal(
      detailParsed.success,
      true,
      `Course ${course.id} must match adminCourseDetailSchema: ${JSON.stringify(detailParsed.error?.issues)}`,
    );

    // Verify ordered units
    for (const unit of course.units || []) {
      const unitParsed = adminUnitAuthoringSchema.safeParse(unit);
      assert.equal(unitParsed.success, true, `Unit ${unit.id} must match adminUnitAuthoringSchema`);
    }
  }

  // Ensure drafts exist in admin mock
  const adminDrafts = mockAdminCourses.filter((c) => c.status === 'draft');
  assert.ok(adminDrafts.length > 0, 'Admin fixtures must contain drafts');
});

test('admin course query keys isolate admin resources by owner', () => {
  assert.deepEqual(queryKeys.adminCourses('admin-user-1'), [
    'owner',
    'admin-user-1',
    'admin-courses',
    {},
  ]);
  assert.deepEqual(queryKeys.adminCourse('admin-user-1', 'c-draft-code-01'), [
    'owner',
    'admin-user-1',
    'admin-course',
    'c-draft-code-01',
  ]);
  assert.throws(() => queryKeys.adminCourse('admin-user-1', ''), /A course ID is required/);
  assert.throws(() => queryKeys.adminCourses(''), /An authenticated owner ID is required/);
});

test('fetchAdminCourses lists drafts, published versions, and archives with filters', async () => {
  resetAdminCourseFixtureState();

  const all = await fetchAdminCourses();
  assert.equal(all.isFixture, true);
  assert.ok(all.courses.length >= mockAdminCourses.length);

  // Status filters
  const draftsOnly = await fetchAdminCourses({ status: 'draft' });
  assert.ok(draftsOnly.courses.every((c) => c.status === 'draft'));
  assert.ok(draftsOnly.courses.length > 0);

  const publishedOnly = await fetchAdminCourses({ status: 'published' });
  assert.ok(publishedOnly.courses.every((c) => c.status === 'published'));

  const archivedOnly = await fetchAdminCourses({ status: 'archived' });
  assert.ok(archivedOnly.courses.every((c) => c.status === 'archived'));

  // Search filter
  const searchResults = await fetchAdminCourses({ search: 'syntax' });
  assert.ok(searchResults.courses.some((c) => c.slug === 'code-syntax-fundamentals'));
});

test('fetchAdminCourseById returns draft detail and throws 404 for unknown ID', async () => {
  resetAdminCourseFixtureState();

  const draft = await fetchAdminCourseById('c-draft-code-01');
  assert.equal(draft.isFixture, true);
  assert.equal(draft.course.id, 'c-draft-code-01');
  assert.equal(draft.course.status, 'draft');
  assert.ok(draft.course.units.length > 0);

  await assert.rejects(fetchAdminCourseById('non-existent-course-id'), {
    status: 404,
    code: 'NOT_FOUND',
  });
});

test('saveAdminCourseDraft creates new draft, updates draft, and enforces stale-edit concurrency (SYS-62)', async () => {
  resetAdminCourseFixtureState();

  // 1. Create a brand new draft
  const newDraftData = {
    title: 'Testing and QA Typing',
    slug: 'testing-qa-typing',
    versionLabel: 'v1.0.0-draft',
    description: 'Drills for test frameworks, assertions, and edge case keywords.',
    level: 'intermediate',
    topic: 'code_prose',
    status: 'draft',
    estimatedHours: 2.5,
    keyFocus: 'Assertions, Mocking, and Test Syntax',
    prerequisites: ['Foundations'],
    objectives: ['Type assert and describe blocks with 98% accuracy'],
    revision: 1,
    units: [
      {
        id: 'u-qa-01',
        unitIndex: 1,
        title: 'Assertion Drills',
        description: 'Common assert methods and expect statements.',
        lessonCount: 2,
        lessons: [],
      },
    ],
  };

  const created = await saveAdminCourseDraft(newDraftData);
  assert.equal(created.isFixture, true);
  assert.ok(created.course.id.startsWith('c-draft-'));
  assert.equal(created.course.title, 'Testing and QA Typing');
  assert.equal(created.course.revision, 1);

  // 2. Update existing draft
  const updatedData = {
    ...created.course,
    description: 'Updated description for testing curriculum.',
  };
  const updated = await saveAdminCourseDraft(updatedData);
  assert.equal(updated.course.description, 'Updated description for testing curriculum.');
  assert.equal(updated.course.revision, 2);

  // 3. Concurrency check: saving with stale revision must reject with 409 STALE_EDIT_CONFLICT
  const staleData = {
    ...created.course,
    revision: 1, // Stale revision
    title: 'Stale Title Overwrite',
  };
  await assert.rejects(
    saveAdminCourseDraft(staleData, 'csrf-mock', { forceSave: false }),
    (err) => err.status === 409 && err.code === 'STALE_EDIT_CONFLICT',
  );

  // 4. Force save overrides conflict when explicitly instructed
  const forced = await saveAdminCourseDraft(staleData, 'csrf-mock', { forceSave: true });
  assert.ok(forced.course.revision > 2);

  // 5. Enforce immutability: published courses cannot be saved directly
  const publishedSave = {
    id: 'c-foundations-01',
    title: 'Attempting Direct Edit to Published',
    slug: 'touch-typing-foundations',
    versionLabel: 'v1.0.0',
    level: 'beginner',
    topic: 'foundations',
    status: 'published',
    estimatedHours: 4.5,
    keyFocus: 'Home row',
    prerequisites: [],
    objectives: ['Test'],
    revision: 3,
    units: [],
  };
  await assert.rejects(
    saveAdminCourseDraft(publishedSave),
    (err) => err.status === 400 && err.code === 'IMMUTABLE_VERSION',
  );
});

test('createSuccessorDraft branches a new draft from an immutable published course (SYS-62)', async () => {
  resetAdminCourseFixtureState();

  const successor = await createSuccessorDraft('c-foundations-01');
  assert.equal(successor.isFixture, true);
  assert.equal(successor.course.status, 'draft');
  assert.ok(successor.course.versionLabel.includes('-draft'));
  assert.ok(successor.course.versionLabel.startsWith('v2.'));
  assert.equal(successor.course.revision, 1);

  // Original published course remains published and intact
  const original = await fetchAdminCourseById('c-foundations-01');
  assert.equal(original.course.status, 'published');
  assert.equal(original.course.versionLabel, 'v1.0.0');
});

test('archiveCourse marks course as archived', async () => {
  resetAdminCourseFixtureState();

  const archived = await archiveCourse('c-draft-code-01');
  assert.equal(archived.course.status, 'archived');

  const fetched = await fetchAdminCourseById('c-draft-code-01');
  assert.equal(fetched.course.status, 'archived');
});

test('admin course reviewer scenarios: empty list, conflict 409, and server error 500', async () => {
  resetAdminCourseFixtureState();

  // Scenario 1: Empty list
  setAdminCourseScenario('empty');
  const emptyRes = await fetchAdminCourses();
  assert.equal(emptyRes.courses.length, 0);

  // Scenario 2: Save conflict
  setAdminCourseScenario('conflict');
  const draftToSave = {
    id: 'c-draft-speed-v2',
    slug: 'speed-and-fluency-v2',
    versionLabel: 'v2.0.0-draft',
    title: 'Speed v2',
    level: 'advanced',
    topic: 'speed',
    status: 'draft',
    estimatedHours: 4.0,
    keyFocus: 'Burst rhythm',
    prerequisites: [],
    objectives: ['Speed'],
    revision: 1,
    units: [],
  };
  let conflictError = null;
  try {
    await saveAdminCourseDraft(draftToSave);
  } catch (error) {
    conflictError = error;
  }
  assert.equal(conflictError?.status, 409);
  assert.equal(conflictError?.code, 'STALE_EDIT_CONFLICT');
  assert.equal(conflictError?.serverRevision, 2);

  // Explicit recovery from the simulated conflict must succeed.
  const forced = await saveAdminCourseDraft(draftToSave, undefined, {
    forceSave: true,
  });
  assert.equal(forced.course.id, 'c-draft-speed-v2');
  assert.equal(forced.course.revision, 2);

  // Scenario 3: Server error
  setAdminCourseScenario('serverError');
  await assert.rejects(
    fetchAdminCourses(),
    (err) => err.status === 500 && err.code === 'SERVER_ERROR',
  );

  // Reset back to default
  resetAdminCourseFixtureState();
  const resetRes = await fetchAdminCourses();
  assert.ok(resetRes.courses.length > 0);
});

test('saveAdminCourseDraft preserves safe 409 codes from real API responses', async () => {
  resetAdminCourseFixtureState();
  const testFetch = globalThis.fetch;
  const csrfToken = 'a'.repeat(64);
  const newDraft = {
    slug: 'foundations-touch-typing',
    versionLabel: 'v1.0.0-draft',
    title: 'Duplicate Slug Draft',
    description: '',
    level: 'beginner',
    topic: 'foundations',
    estimatedHours: 3,
    keyFocus: 'Home row',
    prerequisites: [],
    objectives: ['Type home row accurately'],
    revision: 1,
    units: [],
  };
  const jsonResponse = (body, status) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  try {
    globalThis.fetch = async () =>
      jsonResponse(
        { error: { code: 'SLUG_EXISTS', message: 'private database detail' } },
        409,
      );
    await assert.rejects(
      saveAdminCourseDraft(newDraft, csrfToken),
      (err) => {
        assert.equal(err.status, 409);
        assert.equal(err.code, 'SLUG_EXISTS');
        assert.equal(err.messageKey, 'apiErrors.SLUG_EXISTS');
        assert.equal(err.message, en.apiErrors.SLUG_EXISTS);
        assert.doesNotMatch(err.message, /private/);
        return true;
      },
    );

    globalThis.fetch = async () =>
      jsonResponse(
        { error: { code: 'STALE_EDIT_CONFLICT', message: 'private detail' } },
        409,
      );
    await assert.rejects(
      saveAdminCourseDraft(
        { ...newDraft, id: 'c-draft-code-01', revision: 1 },
        csrfToken,
      ),
      (err) => {
        assert.equal(err.status, 409);
        assert.equal(err.code, 'STALE_EDIT_CONFLICT');
        assert.equal(err.messageKey, 'apiErrors.STALE_EDIT_CONFLICT');
        assert.equal(err.message, en.apiErrors.STALE_EDIT_CONFLICT);
        assert.doesNotMatch(err.message, /private/);
        return true;
      },
    );
  } finally {
    globalThis.fetch = testFetch;
    resetAdminCourseFixtureState();
  }
});

test('course save errors only open the SYS-62 conflict path for STALE_EDIT_CONFLICT', () => {
  const translate = (key) => {
    const value = key
      .split('.')
      .reduce((current, part) => current?.[part], en);
    return typeof value === 'string' ? value : key;
  };

  for (const code of [
    'SLUG_EXISTS',
    'STALE_EDIT_CONFLICT',
    'IMMUTABLE_VERSION',
    'ALREADY_PUBLISHED',
    'VERSION_LABEL_CONFLICT',
    'VALIDATION_FAILED',
  ]) {
    assert.equal(typeof en.apiErrors[code], 'string');
    assert.equal(typeof ar.apiErrors[code], 'string');
  }

  assert.deepEqual(
    classifyCourseDraftSaveError(
      {
        status: 409,
        code: 'SLUG_EXISTS',
        messageKey: 'apiErrors.SLUG_EXISTS',
        message: en.apiErrors.SLUG_EXISTS,
      },
      translate,
    ),
    {
      kind: 'field',
      field: 'slug',
      message: en.apiErrors.SLUG_EXISTS,
    },
  );

  assert.deepEqual(
    classifyCourseDraftSaveError(
      {
        status: 409,
        code: 'STALE_EDIT_CONFLICT',
        messageKey: 'apiErrors.STALE_EDIT_CONFLICT',
        message: en.apiErrors.STALE_EDIT_CONFLICT,
      },
      translate,
    ),
    {
      kind: 'conflict',
      message: en.apiErrors.STALE_EDIT_CONFLICT,
    },
  );

  assert.deepEqual(
    classifyCourseDraftSaveError(
      {
        status: 409,
        code: 'CONFLICT',
        messageKey: 'apiErrors.CONFLICT',
        message: en.apiErrors.CONFLICT,
      },
      translate,
    ),
    {
      kind: 'general',
      message: en.apiErrors.CONFLICT,
    },
  );
});

test('translation dictionaries contain matching English and Arabic adminCourses keys', () => {
  assert.ok(en.adminCourses, 'en.json must have adminCourses dictionary');
  assert.ok(ar.adminCourses, 'ar.json must have adminCourses dictionary');

  const enKeys = Object.keys(en.adminCourses).sort();
  const arKeys = Object.keys(ar.adminCourses).sort();

  assert.deepEqual(enKeys, arKeys, 'Every adminCourses translation key in en.json must exist in ar.json');
  assert.ok(en.nav.adminCourses && ar.nav.adminCourses, 'nav.adminCourses must exist in both locales');
  assert.ok(en.adminNav.courses && ar.adminNav.courses, 'adminNav.courses must exist in both locales');
});

test('adminLessonAuthoringSchema validates lesson metadata, keys, prerequisites, and completion criteria (FE-27)', () => {
  const validLesson = {
    id: 'l-test-1',
    lessonIndex: 1,
    title: 'Home Row Anchors',
    type: 'lesson',
    keysIntroduced: ['a', 's', 'd', 'f'],
    allowedModes: ['practice'],
    difficulty: 'beginner',
    contentRef: 'home-row-anchors',
    prerequisites: [],
    completionCriteria: { minAccuracy: 95, targetWpm: 25 },
  };
  const parsed = adminLessonAuthoringSchema.safeParse(validLesson);
  assert.equal(parsed.success, true, 'Valid lesson payload must pass adminLessonAuthoringSchema');
});

test('validateCourseGraph detects cycles, unreachable lessons, empty units, and impossible fallbacks (SYS-58, SYS-63)', () => {
  // 1. Valid DAG passes
  const validCourse = {
    objectives: ['Master home row'],
    units: [
      {
        id: 'u1',
        unitIndex: 1,
        title: 'Unit 1',
        lessons: [
          { id: 'l1', lessonIndex: 1, title: 'L1', type: 'lesson', prerequisites: [] },
          { id: 'l2', lessonIndex: 2, title: 'L2', type: 'practice', prerequisites: ['l1'] },
        ],
      },
    ],
  };
  const okResult = validateCourseGraph(validCourse);
  assert.equal(okResult.valid, true, 'Valid DAG must pass validation');

  // 2. Cycle detection (l1 -> l2 -> l1)
  const cyclicCourse = {
    objectives: ['Cycle test'],
    units: [
      {
        id: 'u1',
        unitIndex: 1,
        title: 'Unit 1',
        lessons: [
          { id: 'l1', lessonIndex: 1, title: 'Lesson A', type: 'lesson', prerequisites: ['l2'] },
          { id: 'l2', lessonIndex: 2, title: 'Lesson B', type: 'lesson', prerequisites: ['l1'] },
        ],
      },
    ],
  };
  const cycleResult = validateCourseGraph(cyclicCourse);
  assert.equal(cycleResult.valid, false);
  assert.ok(
    cycleResult.issues.some((i) => i.code === 'CYCLE_DETECTED' && (i.nodeId === 'l1' || i.nodeId === 'l2')),
    'Must identify cycle and affected nodes'
  );

  // 3. Unreachable lesson (depends on unknown prerequisite) + impossible fallback
  const badCourse = {
    objectives: ['Unreachable test'],
    units: [
      {
        id: 'u1',
        unitIndex: 1,
        title: 'Unit 1',
        lessons: [
          {
            id: 'l1',
            lessonIndex: 1,
            title: 'Orphan Lesson',
            type: 'lesson',
            prerequisites: ['missing-id'],
            completionCriteria: { minAccuracy: 10, targetWpm: 20 },
          },
        ],
      },
    ],
  };
  const badResult = validateCourseGraph(badCourse);
  assert.equal(badResult.valid, false);
  assert.ok(badResult.issues.some((i) => i.code === 'UNKNOWN_PREREQUISITE' && i.nodeId === 'l1'));
  assert.ok(badResult.issues.some((i) => i.code === 'UNREACHABLE_NODE' && i.nodeId === 'l1'));
  assert.ok(badResult.issues.some((i) => i.code === 'IMPOSSIBLE_FALLBACK' && i.nodeId === 'l1'));
});

test('publishAdminCourse validates, creates immutable published version, and rejects conflicts (SYS-62, FE-27)', async () => {
  resetAdminCourseFixtureState();

  // Validate existing draft c-draft-code-01
  const validation = await validateAdminCourse('c-draft-code-01');
  assert.equal(validation.valid, true);

  // Publish draft
  const pubRes = await publishAdminCourse('c-draft-code-01', { versionLabel: 'v1.0.0', revision: 2 });
  assert.equal(pubRes.course.status, 'published');
  assert.equal(pubRes.course.versionLabel, 'v1.0.0');
  assert.ok(pubRes.course.publishedAt, 'Must record publishedAt timestamp');

  // Re-publishing already published version must fail with 409
  await assert.rejects(
    publishAdminCourse('c-draft-code-01'),
    (err) => err.status === 409 && err.code === 'ALREADY_PUBLISHED'
  );

  // Conflict scenario during publication
  setAdminCourseScenario('conflict');
  await assert.rejects(
    publishAdminCourse('c-draft-speed-v2'),
    (err) => err.status === 409 && err.code === 'STALE_EDIT_CONFLICT'
  );

  resetAdminCourseFixtureState();
});
