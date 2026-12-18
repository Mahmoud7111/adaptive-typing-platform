// Seed starter content and a synthetic Admin for local development without replacing users.
import bcrypt from 'bcrypt';
import { loadEnvironment } from '../src/config/env.js';
import { createDatabase } from '../src/db/prisma.js';
import { assertLocalDatabase } from '../../scripts/database-target.js';
import { seedStarter } from '../src/modules/settings/starter.js';
import { getValidatedContent } from '../src/modules/generation/content.js';
import { importReviewedCourses } from '../src/modules/courses/importer.js';
import { validateCourseDraft } from '../src/modules/courses/validator.js';

// Public, synthetic development credentials; never provision these accounts in production.
export const developmentAdmin = Object.freeze({
  email: 'admin@typeflow.local',
  password: 'TypeFlow!',
});

export const developmentStudent = Object.freeze({
  email: 'student@typeflow.local',
  password: 'TypeFlow!',
});

/**
 * Create an active, verified local Admin when its email is unused. Concurrent or
 * repeated seeds preserve existing passwords, roles, verification and activation.
 * A conflicting existing account is reported, never promoted or reset silently.
 */
export async function seedDevelopmentAdmin(database, config) {
  if (config.NODE_ENV !== 'development') {
    throw new Error('Default Admin seeding requires development mode');
  }
  assertLocalDatabase(config.DATABASE_URL, 'typeflow_dev');

  const passwordHash = await bcrypt.hash(developmentAdmin.password, 10);
  // PostgreSQL handles the unique-email conflict without modifying the existing row.
  const result = await database.user.createMany({
    data: [{
      email: developmentAdmin.email,
      passwordHash,
      role: 'ADMIN',
      isActive: true,
      emailVerifiedAt: new Date(),
      name: 'Local Admin',
      timezone: 'Africa/Cairo',
    }],
    skipDuplicates: true,
  });
  return { created: result.count === 1 };
}

/**
 * Canonical starter development courses seeded alongside the reviewed JSON courses
 * in `server/prisma/content/courses/`. Every lesson declares explicit keys, allowed
 * modes, difficulty, sequential prerequisites, and attainable completion criteria so
 * course progression and deterministic fallback text generation always succeed.
 */
export const STARTER_DEVELOPMENT_COURSES = [
  {
    slug: 'typing-basics',
    versionLabel: 'v1.0',
    title: 'Typing Basics: Home Row & Rhythm',
    description: 'Build reliable muscle memory on the home row before expanding to upper and lower rows.',
    level: 'beginner',
    topic: 'foundations',
    estimatedHours: 3,
    keyFocus: 'Home row anchors and core letter reach',
    tags: ['typing-basics', 'home-row', 'drills'],
    prerequisites: ['English QWERTY keyboard'],
    objectives: ['Type home-row and core letter keys accurately without looking at the keyboard'],
    units: [
      {
        id: 'tb-unit-1',
        unitIndex: 0,
        title: 'Home Row Anchors',
        description: 'Master index and middle finger placement',
        lessonCount: 2,
        lessons: [
          {
            id: 'tb-lesson-1',
            lessonIndex: 0,
            title: 'Index Finger Anchors (F and J)',
            type: 'lesson',
            keysIntroduced: ['f', 'j', 'd', 'k'],
            allowedModes: ['lesson', 'practice'],
            difficulty: 'beginner',
            prerequisites: [],
            text: 'fff jjj ddd kkk fjdk dkjd fjdk dkjd ffjj ddkk fjkd kdjf fjdk dkjd fjkf jdkd',
            completionCriteria: { minAccuracy: 90, targetWpm: 15 },
          },
          {
            id: 'tb-lesson-2',
            lessonIndex: 1,
            title: 'Full Home Row Flow',
            type: 'practice',
            keysIntroduced: ['a', 's', 'l', ';'],
            allowedModes: ['lesson', 'practice'],
            difficulty: 'beginner',
            prerequisites: ['tb-lesson-1'],
            text: 'sad lad asks dad; all fall; a lass asks a dad; flask salad; all lads ask a sad dad;',
            completionCriteria: { minAccuracy: 92, targetWpm: 18 },
          },
        ],
      },
      {
        id: 'tb-unit-2',
        unitIndex: 1,
        title: 'Top & Bottom Row Reach',
        description: 'Expand smoothly from home row to common vowels and consonants',
        lessonCount: 2,
        lessons: [
          {
            id: 'tb-lesson-3',
            lessonIndex: 0,
            title: 'Top Row Vowels (E, I, O, U)',
            type: 'lesson',
            keysIntroduced: ['e', 'i', 'o', 'u', 'r', 't'],
            allowedModes: ['lesson', 'practice'],
            difficulty: 'beginner',
            prerequisites: ['tb-lesson-2'],
            text: 'kids read old stories at dusk as red sails float outside; our tall oak feels like our safe isle',
            completionCriteria: { minAccuracy: 92, targetWpm: 20 },
          },
          {
            id: 'tb-lesson-4',
            lessonIndex: 1,
            title: 'Foundations Checkpoint',
            type: 'checkpoint',
            keysIntroduced: ['n', 'g', 'h'],
            allowedModes: ['practice'],
            difficulty: 'beginner',
            prerequisites: ['tb-lesson-3'],
            text: 'the high green hills shone in sunlight as three friends hiked along the silent trail together',
            completionCriteria: { minAccuracy: 94, targetWpm: 22 },
          },
        ],
      },
    ],
  },
  {
    slug: 'speed-builders',
    versionLabel: 'v1.0',
    title: 'Speed Builders: Cadence & Digraphs',
    description: 'Reduce hesitation on frequent English letter pairs and sustain higher WPM with clean accuracy.',
    level: 'intermediate',
    topic: 'speed',
    estimatedHours: 4,
    keyFocus: 'High-frequency bigrams and steady cadence',
    tags: ['speed', 'rhythm', 'accuracy'],
    prerequisites: ['Typing Basics or full alphabet familiarity'],
    objectives: ['Sustain smooth keystroke intervals across common English words'],
    units: [
      {
        id: 'sb-unit-1',
        unitIndex: 0,
        title: 'Common Digraphs',
        description: 'Smooth transitions on frequent letter pairs',
        lessonCount: 2,
        lessons: [
          {
            id: 'sb-lesson-1',
            lessonIndex: 0,
            title: 'Alternating Hand Rhythm',
            type: 'practice',
            keysIntroduced: ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'e', 'i', 'o', 'r', 't', 'n'],
            allowedModes: ['practice'],
            difficulty: 'intermediate',
            prerequisites: [],
            text: 'light sails glide fast on a fine noon as old kings hike near high hills and free eagles join long flights as friends joke and jest',
            completionCriteria: { minAccuracy: 93, targetWpm: 28 },
          },
          {
            id: 'sb-lesson-2',
            lessonIndex: 1,
            title: 'High-Frequency Word Bursts',
            type: 'practice',
            keysIntroduced: ['c', 'm', 'p', 'u', 'w', 'y'],
            allowedModes: ['practice'],
            difficulty: 'intermediate',
            prerequisites: ['sb-lesson-1'],
            text: 'calm music helps many people type pure classic prose with warm rhythm while keeping our usual words crisp',
            completionCriteria: { minAccuracy: 94, targetWpm: 32 },
          },
        ],
      },
      {
        id: 'sb-unit-2',
        unitIndex: 1,
        title: 'Sustained Pace',
        description: 'Hold accuracy under longer passages',
        lessonCount: 2,
        lessons: [
          {
            id: 'sb-lesson-3',
            lessonIndex: 0,
            title: 'Endurance Drill',
            type: 'review',
            keysIntroduced: ['b', 'v', 'x', 'z'],
            allowedModes: ['practice', 'review'],
            difficulty: 'intermediate',
            prerequisites: ['sb-lesson-2'],
            text: 'brave explorers cross vast hazy valleys before sunset checking six dizzy boxes near the zero zone',
            completionCriteria: { minAccuracy: 94, targetWpm: 36 },
          },
          {
            id: 'sb-lesson-4',
            lessonIndex: 1,
            title: 'Speed Checkpoint',
            type: 'checkpoint',
            keysIntroduced: ['q'],
            allowedModes: ['practice'],
            difficulty: 'intermediate',
            prerequisites: ['sb-lesson-3'],
            text: 'quick squirrels quietly cross the square plaza while five bright lanterns swing above the quiet dock',
            completionCriteria: { minAccuracy: 95, targetWpm: 40 },
          },
        ],
      },
    ],
  },
  {
    slug: 'numbers-and-symbols',
    versionLabel: 'v1.0',
    title: 'Numbers & Everyday Punctuation',
    description: 'Practice digits, commas, periods, and everyday punctuation without breaking typing flow.',
    level: 'intermediate',
    topic: 'numbers_symbols',
    estimatedHours: 3.5,
    keyFocus: 'Punctuation and number-row accuracy',
    tags: ['numbers', 'symbols', 'punctuation'],
    prerequisites: ['Core letter accuracy >= 92%'],
    objectives: ['Type everyday punctuation and numeric sequences confidently'],
    units: [
      {
        id: 'ns-unit-1',
        unitIndex: 0,
        title: 'Everyday Punctuation',
        description: 'Periods, commas, apostrophes, and semicolons',
        lessonCount: 2,
        lessons: [
          {
            id: 'ns-lesson-1',
            lessonIndex: 0,
            title: 'Commas, Periods, and Semicolons',
            type: 'lesson',
            keysIntroduced: ['a', 's', 'd', 'f', 'j', 'k', 'l', 'e', 'i', 'o', 'r', 't', 'n', '.', ',', ';'],
            allowedModes: ['lesson', 'practice'],
            difficulty: 'intermediate',
            prerequisites: [],
            text: 'first, read a line; soon, send a note. later, take a little rest; soon, all kids feel safe. ask jake, if dad likes it; join jill at nine.',
            completionCriteria: { minAccuracy: 92, targetWpm: 22 },
          },
          {
            id: 'ns-lesson-2',
            lessonIndex: 1,
            title: 'Sentence Punctuation Flow',
            type: 'practice',
            keysIntroduced: ['c', 'g', 'h', 'm', 'p', 'u', 'w', 'y', "'", '-'],
            allowedModes: ['practice'],
            difficulty: 'intermediate',
            prerequisites: ['ns-lesson-1'],
            text: "it's a well-paced day; we'll check our high-speed copy, go through each page, and keep calm. we're home-spun, aren't we. yes, it's a long-term goal.",
            completionCriteria: { minAccuracy: 93, targetWpm: 25 },
          },
        ],
      },
      {
        id: 'ns-unit-2',
        unitIndex: 1,
        title: 'Number Row Essentials',
        description: 'Accurate top-row digit reach',
        lessonCount: 1,
        lessons: [
          {
            id: 'ns-lesson-3',
            lessonIndex: 0,
            title: 'Dates & Quantities Checkpoint',
            type: 'checkpoint',
            keysIntroduced: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
            allowedModes: ['practice'],
            difficulty: 'intermediate',
            prerequisites: ['ns-lesson-2'],
            text: 'on march 14, 2026, 35789 runners passed gate 123, 456, and 789; 12345 fans cheered at 067890 steps, 0120 flags.',
            completionCriteria: { minAccuracy: 94, targetWpm: 28 },
          },
        ],
      },
    ],
  },
  {
    slug: 'writing-stories',
    versionLabel: 'v1.0',
    title: 'Writing Stories: Natural Prose & Flow',
    description: 'Practice typing cohesive short stories and narrative paragraphs at steady speed.',
    level: 'advanced',
    topic: 'code_prose',
    estimatedHours: 5,
    keyFocus: 'Multi-sentence narrative flow and rhythm',
    tags: ['stories', 'creative-writing', 'prose'],
    prerequisites: ['Typing Basics or equivalent letter mastery'],
    objectives: ['Maintain >=95% accuracy across natural multi-sentence story passages'],
    units: [
      {
        id: 'ws-unit-1',
        unitIndex: 0,
        title: 'Short Narrative Scenes',
        description: 'Everyday scenes and short story openings',
        lessonCount: 2,
        lessons: [
          {
            id: 'ws-lesson-1',
            lessonIndex: 0,
            title: 'Setting the Scene',
            type: 'practice',
            keysIntroduced: ['a', 'd', 'e', 'f', 'g', 'h', 'i', 'k', 'l', 'm', 'n', 'o', 'r', 's', 't', 'u', 'w', '.', ','],
            allowedModes: ['practice'],
            difficulty: 'advanced',
            prerequisites: [],
            text: 'late in autumn, a small lantern shone near the old stone gate. wind walked through tall oaks. warm light fell fast on the dark road, far from home, while kids took a look.',
            completionCriteria: { minAccuracy: 94, targetWpm: 34 },
          },
          {
            id: 'ws-lesson-2',
            lessonIndex: 1,
            title: 'Character & Dialogue Flow',
            type: 'practice',
            keysIntroduced: ['b', 'c', 'j', 'p', 'v', 'y', "'", '?'],
            allowedModes: ['practice'],
            difficulty: 'advanced',
            prerequisites: ['ws-lesson-1'],
            text: "did you see clare's blue journal by the porch? asked paul. i'm sure she's just left it near my coat, or did jack move it? perhaps we can visit every bench?",
            completionCriteria: { minAccuracy: 94, targetWpm: 38 },
          },
        ],
      },
      {
        id: 'ws-unit-2',
        unitIndex: 1,
        title: 'Extended Storytelling',
        description: 'Longer natural passages with varied vocabulary',
        lessonCount: 2,
        lessons: [
          {
            id: 'ws-lesson-3',
            lessonIndex: 0,
            title: 'Action & Pacing',
            type: 'review',
            keysIntroduced: ['q', 'x', 'z', ';', '!'],
            allowedModes: ['practice', 'review'],
            difficulty: 'advanced',
            prerequisites: ['ws-lesson-2'],
            text: 'watch out! the quick fox darted past the quiet plaza; its wild zigzag made every guard freeze! zero time remained; quickly, six extra boxes fell; stay alert!',
            completionCriteria: { minAccuracy: 95, targetWpm: 42 },
          },
          {
            id: 'ws-lesson-4',
            lessonIndex: 1,
            title: 'Storyteller Checkpoint',
            type: 'checkpoint',
            keysIntroduced: ['-'],
            allowedModes: ['practice'],
            difficulty: 'advanced',
            prerequisites: ['ws-lesson-3'],
            text: 'through the fog-covered valley, the well-worn path led to a stone-walled inn. every weary traveler paused, stepped inside, and shared a long-awaited meal.',
            completionCriteria: { minAccuracy: 95, targetWpm: 45 },
          },
        ],
      },
    ],
  },
];

/**
 * Detect legacy v1.0 starter course snapshots seeded before explicit prerequisites,
 * allowedModes, and completionCriteria were added. Preserves already-valid or
 * admin-edited snapshots while allowing `npm run db:seed` to repair old local DBs.
 */
function needsStarterCurriculumRepair(existingVersion) {
  if (!existingVersion || existingVersion.status !== 'published') {
    return false;
  }
  const units = Array.isArray(existingVersion.units) ? existingVersion.units : [];
  if (units.length === 0) {
    return true;
  }
  return units.some((unit) => {
    const lessons = Array.isArray(unit?.lessons) ? unit.lessons : [];
    return lessons.some((lesson) => !lesson?.completionCriteria || !Array.isArray(lesson?.allowedModes));
  });
}

/**
 * Seed starter published courses for local development only so catalog, tags,
 * levels, and course-linked adaptive generation can be tested without touching test DBs.
 * Every starter course is validated with `validateCourseDraft` before writing.
 */
export async function seedDevelopmentCourses(database, config) {
  if (config.NODE_ENV !== 'development') {
    throw new Error('Default Course seeding requires development mode');
  }

  const content = await getValidatedContent();
  const reviewedResult = await importReviewedCourses(database, { content });

  let createdCount = reviewedResult.createdCount;
  let skippedCount = reviewedResult.skippedCount;
  let updatedCount = 0;

  for (const item of STARTER_DEVELOPMENT_COURSES) {
    const validation = validateCourseDraft(item, content);
    if (!validation.valid) {
      const messages = validation.issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => `${issue.code}: ${issue.message}`)
        .join('; ');
      throw new Error(`Starter course "${item.slug}" failed validation: ${messages}`);
    }

    const course = await database.course.upsert({
      where: { slug: item.slug },
      update: {},
      create: { slug: item.slug },
    });

    const existingVersion = await database.courseVersion.findUnique({
      where: {
        courseId_versionLabel: {
          courseId: course.id,
          versionLabel: item.versionLabel,
        },
      },
    });

    if (existingVersion) {
      // Repair legacy incomplete v1.0 starter snapshots while preserving valid/edited versions.
      if (needsStarterCurriculumRepair(existingVersion)) {
        await database.courseVersion.update({
          where: { id: existingVersion.id },
          data: {
            units: item.units,
          },
        });
        updatedCount += 1;
      } else {
        skippedCount += 1;
      }
      continue;
    }

    await database.courseVersion.create({
      data: {
        courseId: course.id,
        versionLabel: item.versionLabel,
        title: item.title,
        description: item.description,
        level: item.level,
        topic: item.topic,
        status: 'published',
        estimatedHours: item.estimatedHours,
        keyFocus: item.keyFocus,
        tags: item.tags,
        prerequisites: item.prerequisites,
        objectives: item.objectives,
        units: item.units,
        publishedAt: new Date(),
      },
    });
    createdCount += 1;
  }

  return { createdCount, skippedCount, updatedCount };
}

/**
 * Seed Theme, Word, BlockedWord, and Badge reference tables for local development.
 */
export async function seedDevelopmentCatalogData(database, config) {
  if (config.NODE_ENV !== 'development') {
    throw new Error('Development catalog seeding requires development mode');
  }

  const content = await getValidatedContent();
  const themeByWordList = new Map();
  for (const theme of content.themes ?? []) {
    const savedTheme = await database.theme.upsert({
      where: { name: theme.label },
      update: {},
      create: { name: theme.label },
    });
    for (const listId of theme.wordListIds ?? []) {
      themeByWordList.set(listId, savedTheme.id);
    }
  }

  const wordRows = [];
  for (const list of content.wordLists ?? []) {
    const themeId = themeByWordList.get(list.id) ?? null;
    for (const word of list.words ?? []) {
      wordRows.push({ word, themeId });
    }
  }
  if (wordRows.length > 0) {
    await database.word.createMany({ data: wordRows, skipDuplicates: true });
  }

  const blockedRows = (content.blockedWords ?? []).map((word) => ({ word }));
  if (blockedRows.length > 0) {
    await database.blockedWord.createMany({ data: blockedRows, skipDuplicates: true });
  }

  const starterBadges = [
    { code: 'first_session', name: 'First Steps', description: 'Completed your first typing session.' },
    { code: 'accuracy_95', name: 'Precision Typist', description: 'Reached 95% or higher raw accuracy.' },
    { code: 'speed_40_wpm', name: 'Steady Pace', description: 'Reached 40+ net WPM.' },
    { code: 'streak_3_days', name: 'Consistent Habit', description: 'Practiced for 3 consecutive days.' },
    { code: 'home_row_master', name: 'Home Row Master', description: 'Mastered all home-row keys.' },
  ];
  for (const badge of starterBadges) {
    await database.badge.upsert({
      where: { code: badge.code },
      update: { name: badge.name, description: badge.description },
      create: badge,
    });
  }
}

/**
 * Create a verified Demo Student with realistic starter progress, sessions,
 * badges, course enrollments, forum activity, and admin audit log.
 * Preserves existing accounts and progress on repeat runs.
 */
export async function seedDevelopmentStudentAndActivity(database, config) {
  if (config.NODE_ENV !== 'development') {
    throw new Error('Default Student seeding requires development mode');
  }
  assertLocalDatabase(config.DATABASE_URL, 'typeflow_dev');

  const passwordHash = await bcrypt.hash(developmentStudent.password, 10);
  const result = await database.user.createMany({
    data: [{
      email: developmentStudent.email,
      passwordHash,
      role: 'STUDENT',
      isActive: true,
      emailVerifiedAt: new Date(),
      name: 'Demo Student',
      timezone: 'Africa/Cairo',
      xp: 1250,
      level: 3,
      streak: 4,
      targetWpm: 45,
      placementDone: true,
      lastPracticeDate: new Date().toISOString().slice(0, 10),
    }],
    skipDuplicates: true,
  });

  const student = await database.user.findUnique({ where: { email: developmentStudent.email } });
  const admin = await database.user.findUnique({ where: { email: developmentAdmin.email } });
  if (!student) return { created: false };

  // Seed clean unlocked KeyStat rows (no pre-mastered or synthetic evidence) if missing.
  const existingKeys = await database.keyStat.count({ where: { userId: student.id } });
  if (existingKeys === 0) {
    const allKeys = [...'abcdefghijklmnopqrstuvwxyz,./;'];
    const keyRows = allKeys.map((key) => ({
      userId: student.id,
      key,
      status: 'in_progress',
    }));
    await database.keyStat.createMany({ data: keyRows, skipDuplicates: true });
  }

  // Seed sample sessions and daily activity if student has no sessions yet.
  const existingSessions = await database.typingSession.count({ where: { userId: student.id } });
  if (existingSessions === 0) {
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    await database.typingSession.create({
      data: {
        userId: student.id,
        mode: 'practice',
        text: 'fall flask jaffa salad fall flask sad lad ask',
        source: 'fallback',
        status: 'completed',
        rules: { modePolicyVersion: 'session-modes-v1', scoringVersion: 'replay-v1', difficulty: 1 },
        settingsId: 'teammate-migration-v1',
        startedAt: yesterday,
        expiresAt: new Date(yesterday.getTime() + 3600000),
        completedAt: new Date(yesterday.getTime() + 45000),
        durationMs: 45000,
        grossWpm: 44,
        netWpm: 42,
        rawAccuracy: 96.8,
        finalAccuracy: 98.0,
        xpEarned: 120,
      },
    });
    await database.typingSession.create({
      data: {
        userId: student.id,
        mode: 'practice',
        text: 'fall flask jaffa salad ask dad sad lad flask fall',
        source: 'fallback',
        status: 'completed',
        rules: { modePolicyVersion: 'session-modes-v1', scoringVersion: 'replay-v1', difficulty: 2 },
        settingsId: 'teammate-migration-v1',
        startedAt: now,
        expiresAt: new Date(now.getTime() + 3600000),
        completedAt: new Date(now.getTime() + 180000),
        durationMs: 180000,
        grossWpm: 48,
        netWpm: 46,
        rawAccuracy: 97.2,
        finalAccuracy: 98.5,
        xpEarned: 250,
      },
    });
    await database.dailyActivity.upsert({
      where: {
        userId_localDate: {
          userId: student.id,
          localDate: now.toISOString().slice(0, 10),
        },
      },
      update: {},
      create: {
        userId: student.id,
        localDate: now.toISOString().slice(0, 10),
        timezone: 'Africa/Cairo',
        durationMs: 225000,
      },
    });
  }

  // Award starter badges if not yet granted.
  const badges = await database.badge.findMany({
    where: { code: { in: ['first_session', 'accuracy_95', 'speed_40_wpm', 'streak_3_days'] } },
  });
  if (badges.length > 0) {
    await database.userBadge.createMany({
      data: badges.map((badge) => ({ userId: student.id, badgeId: badge.id })),
      skipDuplicates: true,
    });
  }

  // Enroll Demo Student in typing-basics and writing-stories if not already enrolled.
  for (const [slug, completedLessonIds] of [['typing-basics', ['tb-lesson-1']], ['writing-stories', []]]) {
    const version = await database.courseVersion.findFirst({
      where: { course: { slug }, status: 'published' },
      orderBy: { publishedAt: 'desc' },
    });
    if (version) {
      await database.courseEnrollment.createMany({
        data: [{
          userId: student.id,
          courseId: version.courseId,
          courseVersionId: version.id,
          status: 'active',
          completedLessonIds,
        }],
        skipDuplicates: true,
      });
    }
  }

  if (admin) {
    const existingAudit = await database.adminAuditLog.count({ where: { adminId: admin.id } });
    if (existingAudit === 0) {
      await database.adminAuditLog.create({
        data: {
          adminId: admin.id,
          action: 'DEV_SEED_INITIALIZED',
          targetType: 'CourseCatalog',
          details: { seededCourses: ['typing-basics', 'speed-builders', 'numbers-and-symbols', 'writing-stories'] },
        },
      });
    }
  }

  return { created: result.count === 1 };
}

/** Seed only the documented local database; test content seeds omit the default Admin. */
async function main() {
  const config = loadEnvironment();
  if (config.NODE_ENV === 'production') {
    throw new Error('Local database seeds cannot run in production');
  }
  assertLocalDatabase(config.DATABASE_URL, config.NODE_ENV === 'test' ? 'typeflow_test' : 'typeflow_dev');

  const database = createDatabase(config.DATABASE_URL);
  try {
    await seedStarter(database);
    console.log('Starter key groups and versioned prototype policy are available.');

    if (config.NODE_ENV === 'development') {
      const { created } = await seedDevelopmentAdmin(database, config);
      console.log(created
        ? `Created verified local Admin: ${developmentAdmin.email}`
        : `Kept existing account unchanged: ${developmentAdmin.email}`);

      await seedDevelopmentCatalogData(database, config);
      const { createdCount, skippedCount, updatedCount } = await seedDevelopmentCourses(database, config);
      console.log(
        `Starter development courses ready (${createdCount} created, ${updatedCount} repaired, ${skippedCount} preserved unchanged).`,
      );

      const studentResult = await seedDevelopmentStudentAndActivity(database, config);
      console.log(studentResult.created
        ? `Created verified Demo Student: ${developmentStudent.email}`
        : `Kept existing Demo Student unchanged: ${developmentStudent.email}`);
    }
  } finally {
    await database.$disconnect();
  }
}

if (import.meta.main) {
  await main();
}
