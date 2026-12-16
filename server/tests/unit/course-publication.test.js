/**
 * Unit tests for BE-12 course graph validation, alphabet/fallback feasibility,
 * immutable publication, optimistic concurrency, successor drafts, and safe preview
 * (SYS-58, SYS-62, SYS-63).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validateCourseDraft } from '../../src/modules/courses/validator.js';
import { createCoursePublicationService } from '../../src/modules/courses/publication.js';

function makeValidCourse(overrides = {}) {
  return {
    slug: 'home-row-basics',
    versionLabel: 'v1.0.0-draft',
    title: 'Home Row Basics',
    description: 'Foundational touch typing drill sequence.',
    level: 'beginner',
    topic: 'foundations',
    estimatedHours: 3.5,
    keyFocus: 'ASDF JKL;',
    tags: ['foundations'],
    prerequisites: [],
    objectives: ['Achieve 95% raw accuracy on home row anchors'],
    units: [
      {
        id: 'u-1',
        unitIndex: 1,
        title: 'Home Row',
        description: 'Anchor keys',
        lessonCount: 2,
        lessons: [
          {
            id: 'l-1',
            lessonIndex: 1,
            title: 'Left Anchors (ASDF)',
            type: 'lesson',
            keysIntroduced: ['a', 's', 'd', 'f'],
            prerequisites: [],
            completionCriteria: { minAccuracy: 94, targetWpm: 20 },
          },
          {
            id: 'l-2',
            lessonIndex: 2,
            title: 'Right Anchors (JKL;)',
            type: 'checkpoint',
            keysIntroduced: ['j', 'k', 'l', ';'],
            prerequisites: ['l-1'],
            completionCriteria: { minAccuracy: 95, targetWpm: 25 },
          },
        ],
      },
    ],
    ...overrides,
  };
}

/** In-memory transactional Prisma stub for deterministic publication service tests. */
function createMemoryDatabase() {
  const courses = new Map();
  const versions = new Map();
  let writeCount = 0;

  const db = {
    getWriteCount: () => writeCount,
    course: {
      async findUnique({ where, include }) {
        const course = [...courses.values()].find(
          (c) => (where.id && c.id === where.id) || (where.slug && c.slug === where.slug),
        );
        if (!course) return null;
        if (include?.versions) {
          const matching = [...versions.values()]
            .filter((v) => v.courseId === course.id)
            .sort((a, b) => b.updatedAt - a.updatedAt);
          return { ...course, versions: include.versions.take ? matching.slice(0, include.versions.take) : matching };
        }
        return course;
      },
      async create({ data }) {
        writeCount += 1;
        if ([...courses.values()].some((c) => c.slug === data.slug)) {
          const err = new Error('Unique slug');
          err.code = 'P2002';
          throw err;
        }
        const courseId = randomUUID();
        const now = new Date('2026-12-10T10:00:00.000Z');
        const course = { id: courseId, slug: data.slug, createdAt: now, updatedAt: now };
        courses.set(courseId, course);

        const versionId = randomUUID();
        const version = {
          id: versionId,
          courseId,
          publishedAt: null,
          createdAt: now,
          updatedAt: now,
          ...data.versions.create,
        };
        versions.set(versionId, version);
        return { ...course, versions: [version] };
      },
    },
    courseVersion: {
      async findMany({ where = {}, select }) {
        let rows = [...versions.values()];
        if (where.courseId) rows = rows.filter((v) => v.courseId === where.courseId);
        if (where.status) rows = rows.filter((v) => v.status === where.status);
        if (select?.versionLabel) {
          return rows.map((v) => ({ versionLabel: v.versionLabel }));
        }
        return rows.map((v) => ({ ...v, course: courses.get(v.courseId) }));
      },
      async findUnique({ where }) {
        const v = versions.get(where.id);
        return v ? { ...v, course: courses.get(v.courseId) } : null;
      },
      async findFirst({ where }) {
        const rows = [...versions.values()]
          .filter((v) => !where.courseId || v.courseId === where.courseId)
          .sort((a, b) => b.updatedAt - a.updatedAt);
        return rows[0] ? { ...rows[0], course: courses.get(rows[0].courseId) } : null;
      },
      async create({ data }) {
        writeCount += 1;
        const dup = [...versions.values()].some(
          (v) => v.courseId === data.courseId && v.versionLabel === data.versionLabel,
        );
        if (dup) {
          const err = new Error('Duplicate version label');
          err.code = 'P2002';
          throw err;
        }
        const now = new Date('2026-12-10T10:05:00.000Z');
        const version = { id: randomUUID(), createdAt: now, updatedAt: now, ...data };
        versions.set(version.id, version);
        return { ...version, course: courses.get(version.courseId) };
      },
      async update({ where, data }) {
        writeCount += 1;
        const current = versions.get(where.id);
        if (!current) throw new Error('Not found');
        if (data.versionLabel && data.versionLabel !== current.versionLabel) {
          const dup = [...versions.values()].some(
            (v) =>
              v.id !== current.id &&
              v.courseId === current.courseId &&
              v.versionLabel === data.versionLabel,
          );
          if (dup) {
            const err = new Error('Duplicate version label');
            err.code = 'P2002';
            throw err;
          }
        }
        const next = { ...current, ...data, updatedAt: new Date('2026-12-10T10:10:00.000Z') };
        versions.set(where.id, next);
        return { ...next, course: courses.get(next.courseId) };
      },
    },
    async $transaction(work) {
      return work(db);
    },
  };

  return db;
}

test('validateCourseDraft accepts valid DAG and rejects cycles, unreachable nodes, and impossible fallbacks (SYS-58, SYS-63)', () => {
  // Valid course passes with zero LLM dependency
  const ok = validateCourseDraft(makeValidCourse());
  assert.equal(ok.valid, true);
  assert.equal(ok.issues.length, 0);

  // Cycle between l-1 and l-2
  const cyclic = makeValidCourse({
    units: [
      {
        id: 'u-1',
        unitIndex: 1,
        title: 'Cycle Unit',
        lessons: [
          { id: 'l-1', lessonIndex: 1, title: 'Lesson A', type: 'lesson', prerequisites: ['l-2'], keysIntroduced: ['a'] },
          { id: 'l-2', lessonIndex: 2, title: 'Lesson B', type: 'lesson', prerequisites: ['l-1'], keysIntroduced: ['s'] },
        ],
      },
    ],
  });
  const cycleRes = validateCourseDraft(cyclic);
  assert.equal(cycleRes.valid, false);
  assert.ok(cycleRes.issues.some((i) => i.code === 'CYCLE_DETECTED' && i.nodeId === 'l-1'));
  assert.ok(cycleRes.issues.some((i) => i.code === 'CYCLE_DETECTED' && i.nodeId === 'l-2'));

  // Unknown prerequisite + unreachable node + non-printable impossible key + unattainable accuracy
  const broken = makeValidCourse({
    units: [
      {
        id: 'u-1',
        unitIndex: 1,
        title: 'Broken Unit',
        lessons: [
          {
            id: 'l-orphan',
            lessonIndex: 1,
            title: 'Orphan Drill',
            type: 'lesson',
            prerequisites: ['other-version-lesson'],
            keysIntroduced: ['\n'],
            completionCriteria: { minAccuracy: 20, targetWpm: 300 },
          },
        ],
      },
    ],
  });
  const brokenRes = validateCourseDraft(broken);
  assert.equal(brokenRes.valid, false);
  assert.ok(brokenRes.issues.some((i) => i.code === 'UNKNOWN_PREREQUISITE' && i.nodeId === 'l-orphan'));
  assert.ok(brokenRes.issues.some((i) => i.code === 'UNREACHABLE_NODE' && i.nodeId === 'l-orphan'));
  assert.ok(brokenRes.issues.some((i) => i.code === 'IMPOSSIBLE_FALLBACK' && i.nodeId === 'l-orphan'));
  assert.ok(brokenRes.issues.some((i) => i.code === 'INVALID_COMPLETION_POLICY' && i.nodeId === 'l-orphan'));
});

test('publication service enforces optimistic concurrency, blocks invalid drafts, supports retry-safe publish, successor drafts, and zero-write preview (SYS-62, SYS-63)', async () => {
  const db = createMemoryDatabase();
  const auditEvents = [];
  const admin = { id: 'admin-1', role: 'ADMIN' };
  const service = createCoursePublicationService({
    database: db,
    now: () => new Date('2026-12-10T12:00:00.000Z'),
    auditLog: (event) => auditEvents.push(event),
  });

  // 1. Create initial draft
  const { course: created } = await service.createDraft(admin, makeValidCourse());
  assert.equal(created.status, 'draft');
  assert.equal(created.revision, 1);

  // 2. Preview performs zero database writes and awards zero rewards
  const writesBeforePreview = db.getWriteCount();
  const preview = await service.preview(created.id, { mode: 'experienced' });
  assert.equal(db.getWriteCount(), writesBeforePreview, 'Preview must not write to the database');
  assert.equal(preview.isPreview, true);
  assert.equal(preview.awardsRewards, false);
  assert.equal(preview.validation.valid, true);

  // 3. Update draft increments revision and rejects stale edits with 409
  const { course: updated } = await service.updateDraft(admin, created.id, {
    ...makeValidCourse({ title: 'Home Row Basics Revised' }),
    expectedRevision: 1,
  });
  assert.equal(updated.revision, 2);

  await assert.rejects(
    service.updateDraft(admin, created.id, {
      ...makeValidCourse({ title: 'Stale Write' }),
      expectedRevision: 1,
    }),
    (err) => err.status === 409 && err.code === 'STALE_EDIT_CONFLICT',
  );

  // 4. Invalid graph is blocked before publication (422)
  const { course: badDraft } = await service.createDraft(
    admin,
    makeValidCourse({ slug: 'broken-course', units: [] }),
  );
  await assert.rejects(
    service.publish(admin, badDraft.id, { expectedRevision: 1 }),
    (err) => err.status === 422 && err.code === 'VALIDATION_FAILED',
  );

  // 5. Valid publish succeeds without any LLM and identical retry is idempotent
  const { course: published } = await service.publish(admin, created.id, {
    versionLabel: 'v1.0.0',
    expectedRevision: 2,
  });
  assert.equal(published.status, 'published');
  assert.equal(published.versionLabel, 'v1.0.0');
  assert.equal(published.revision, 3);

  const retryPublish = await service.publish(admin, created.id, {
    versionLabel: 'v1.0.0',
    expectedRevision: 2,
  });
  assert.equal(retryPublish.course.id, published.id);
  assert.equal(retryPublish.course.revision, 3);

  // 6. Direct edit on published version is rejected (400 IMMUTABLE_VERSION)
  await assert.rejects(
    service.updateDraft(admin, created.id, {
      ...makeValidCourse({ title: 'Attempted Mutation' }),
      expectedRevision: 3,
    }),
    (err) => err.status === 400 && err.code === 'IMMUTABLE_VERSION',
  );

  // 7. Successor draft creates a fresh v2.0.0-draft while original v1.0.0 remains immutable
  const { course: successor } = await service.createSuccessorDraft(admin, created.id);
  assert.equal(successor.status, 'draft');
  assert.equal(successor.versionLabel, 'v2.0.0-draft');
  assert.notEqual(successor.id, published.id);

  const originalCheck = await service.detail(published.id);
  assert.equal(originalCheck.course.status, 'published');
  assert.equal(originalCheck.course.versionLabel, 'v1.0.0');

  // 8. Archiving preserves version row and emits audit events for every material change
  const { course: archived } = await service.archive(admin, published.id);
  assert.equal(archived.status, 'archived');

  const actions = auditEvents.map((e) => e.action);
  assert.ok(actions.includes('COURSE_DRAFT_CREATED'));
  assert.ok(actions.includes('COURSE_DRAFT_UPDATED'));
  assert.ok(actions.includes('COURSE_VERSION_PUBLISHED'));
  assert.ok(actions.includes('COURSE_SUCCESSOR_DRAFT_CREATED'));
  assert.ok(actions.includes('COURSE_VERSION_ARCHIVED'));
});
