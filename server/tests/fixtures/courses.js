/**
 * Shared course, version, and novice/experienced profile fixtures for BE-10
 * unit and integration suites. Keeps course fixture structures aligned with
 * the published catalog, enrollment, and objective-evaluation contracts.
 */
import { randomUUID } from 'node:crypto';

/**
 * Build an ordered two-unit foundational course payload with unique IDs
 * scoped to `prefix` so parallel or repeated runs never collide.
 *
 * @param {string} [prefix=randomUUID().slice(0, 8)] Unique identifier prefix.
 * @returns {Array<object>} Ordered units array compatible with `CourseVersion.units`.
 */
export function buildFoundationalCourseUnits(prefix = randomUUID().slice(0, 8)) {
  return [
    {
      id: `${prefix}-u1`,
      unitIndex: 0,
      title: 'Home Row Foundations',
      description: 'Anchor fingers on F and J and master the home row.',
      lessonCount: 2,
      lessons: [
        {
          id: `${prefix}-l1`,
          lessonIndex: 0,
          title: 'F and J Anchors',
          type: 'lesson',
          keysIntroduced: ['f', 'j'],
        },
        {
          id: `${prefix}-l2`,
          lessonIndex: 1,
          title: 'D and K Reach',
          type: 'practice',
          keysIntroduced: ['d', 'k'],
        },
      ],
    },
    {
      id: `${prefix}-u2`,
      unitIndex: 1,
      title: 'Top Row Expansion',
      description: 'Extend reach smoothly to upper-row vowels and consonants.',
      lessonCount: 1,
      lessons: [
        {
          id: `${prefix}-l3`,
          lessonIndex: 0,
          title: 'E and I Checkpoint',
          type: 'checkpoint',
          keysIntroduced: ['e', 'i'],
        },
      ],
    },
  ];
}

/**
 * Deterministic learner skill-profile fixtures representing novice and
 * experienced typists for course-entry and objective-transfer tests.
 */
export const LEARNER_SKILL_PROFILES = {
  novice: {
    label: 'Novice learner with no prior key evidence',
    placementDone: false,
    keyStats: [],
  },
  experiencedHomeRow: {
    label: 'Experienced learner with mastered home-row keys',
    placementDone: true,
    keyStats: ['a', 's', 'd', 'f', 'j', 'k', 'l'].map((key) => ({
      key,
      status: 'mastered',
      accuracy: 98.5,
      avgMs: 180,
      attempts: 45,
      latencySamples: 40,
      sessions: 3,
    })),
  },
};

/**
 * Persist an isolated Course and CourseVersion pair in `typeflow_test` and
 * return a cleanup callback so each test cleans up only its own rows.
 *
 * @param {object} database Prisma client connected to `typeflow_test`.
 * @param {object} [options={}] Course metadata overrides.
 * @returns {Promise<{ course: object, version: object, cleanup: () => Promise<void> }>}
 */
export async function createIsolatedCourseFixture(
  database,
  {
    slugSuffix = randomUUID().slice(0, 8),
    status = 'published',
    title = 'BE-10 Test Foundations Course',
    level = 'beginner',
    topic = 'foundations',
    versionLabel = 'v1.0',
    units = buildFoundationalCourseUnits(slugSuffix),
  } = {},
) {
  const slug = `be10-${slugSuffix}`;
  const course = await database.course.create({
    data: { slug },
  });

  const version = await database.courseVersion.create({
    data: {
      courseId: course.id,
      versionLabel,
      title,
      description: `${title} description`,
      level,
      topic,
      status,
      estimatedHours: 3,
      keyFocus: 'Home row and top row accuracy',
      prerequisites: ['English QWERTY'],
      objectives: ['Type home-row anchor keys accurately without looking'],
      units,
      publishedAt: status === 'draft' ? null : new Date('2026-11-01T00:00:00.000Z'),
    },
  });

  async function cleanup() {
    await database.courseEnrollment.deleteMany({
      where: { courseId: course.id },
    });
    await database.courseVersion.deleteMany({
      where: { courseId: course.id },
    });
    await database.course.deleteMany({
      where: { id: course.id },
    });
  }

  return { course, version, cleanup };
}
