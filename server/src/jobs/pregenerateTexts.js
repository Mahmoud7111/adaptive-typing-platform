/**
 * Durable, checkpointed pre-generation of validated, version-compatible exercise
 * texts for active key groups and published course lessons (SYS-28, SYS-52).
 */
import { CONTENT_VALIDATION_VERSION } from '@typeflow/shared';
import { buildLengthWindow, buildSpec } from '../modules/adaptive/buildSpec.js';
import { getValidatedContent } from '../modules/generation/content.js';
import { buildGenerationCacheKey, createGenerationCache } from '../modules/generation/cache.js';
import { createGenerationService } from '../modules/generation/service.js';

/**
 * Pre-generate and cache validated PracticeText rows for active key groups
 * and published courses, resuming cleanly from a saved checkpoint.
 * @param {object} options
 * @param {object} options.database Prisma client.
 * @param {object} [options.config] Server configuration.
 * @param {object} [options.generationService] Optional pre-built generation service.
 * @param {Function} [options.now] Clock returning Date.
 * @param {object|null} [options.checkpoint] Saved JobRun checkpoint.
 * @param {Function} [options.saveCheckpoint] Incremental checkpoint persistence callback.
 * @returns {Promise<object>} Sanitized run summary and updated checkpoint.
 */
export async function pregenerateTexts({
  database,
  config = {},
  generationService,
  now = () => new Date(),
  checkpoint = null,
  saveCheckpoint = async () => {},
}) {
  const settings = await database.settingVersion.findUnique({
    where: { id: 'teammate-migration-v1' },
  });
  if (!settings) {
    const err = new Error('Practice settings version is missing');
    err.code = 'CONTENT_NOT_READY';
    throw err;
  }

  const content = await getValidatedContent();
  const groups = await database.keyGroup.findMany({
    where: { isActive: true },
    orderBy: { id: 'asc' },
  });
  const publishedVersions = database.courseVersion
    ? await database.courseVersion.findMany({
      where: { status: 'published' },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    })
    : [];

  const cache = createGenerationCache(database, { now });
  const service = generationService ?? createGenerationService({ database, config, cache, now });

  const candidates = [];
  const cumulativeKeys = [];
  for (const group of groups) {
    for (const ch of group.keys) {
      if (!cumulativeKeys.includes(ch)) cumulativeKeys.push(ch);
    }
    const allowedCharacters = [...cumulativeKeys, ' '];
    const focusKeys = [...group.keys].slice(0, 4);
    const built = buildSpec({
      mode: 'practice',
      allowedCharacters,
      focusKeys,
      difficulty: cumulativeKeys.length >= 22 ? 2 : 1,
      length: buildLengthWindow(cumulativeKeys.length <= 10 ? 75 : 95),
      wordListIds: content.wordLists.map((list) => list.id),
      settingsVersion: settings.id,
      engineVersion: 'teammate-migration-v1',
      contentVersion: content.version,
      validationVersion: CONTENT_VALIDATION_VERSION,
      themes: content.themes,
      wordLists: content.wordLists,
    });
    if (built.ok) {
      candidates.push({
        spec: built.spec,
        keys: cumulativeKeys.map((key) => ({ key, weight: 1 })),
        relaxations: built.relaxations,
      });
    }
  }

  for (const version of publishedVersions) {
    const units = Array.isArray(version.units) ? version.units : [];
    const tags = Array.isArray(version.tags) ? version.tags.map(String) : [];
    for (const unit of units) {
      const lessons = Array.isArray(unit.lessons) ? unit.lessons : [];
      for (const lesson of lessons) {
        const introduced = Array.isArray(lesson.keysIntroduced) && lesson.keysIntroduced.length > 0
          ? lesson.keysIntroduced.map(String)
          : cumulativeKeys;
        if (introduced.length === 0) continue;
        const allowedCharacters = [...new Set([...introduced, ' '])];
        const focusKeys = introduced.slice(0, 4);
        const built = buildSpec({
          mode: 'lesson',
          allowedCharacters,
          focusKeys,
          difficulty: version.level === 'advanced' && introduced.length >= 22 ? 3 : 1,
          length: buildLengthWindow(introduced.length <= 10 ? 75 : 110),
          wordListIds: content.wordLists.map((list) => list.id),
          course: {
            versionId: version.id,
            lessonId: String(lesson.id),
            ...(version.topic ? { topic: version.topic } : {}),
            ...(tags.length > 0 ? { tags } : {}),
          },
          settingsVersion: settings.id,
          engineVersion: 'teammate-migration-v1',
          contentVersion: content.version,
          validationVersion: CONTENT_VALIDATION_VERSION,
          themes: content.themes,
          wordLists: content.wordLists,
        });
        if (built.ok) {
          candidates.push({
            spec: built.spec,
            keys: introduced.map((key) => ({ key, weight: 1 })),
            relaxations: built.relaxations,
          });
        }
      }
    }
  }

  const completedSet = new Set(
    Array.isArray(checkpoint?.completedCacheKeys) ? checkpoint.completedCacheKeys : [],
  );
  let generatedCount = 0;
  let skippedCachedCount = 0;

  for (const item of candidates) {
    const cacheKey = buildGenerationCacheKey(item.spec);
    if (completedSet.has(cacheKey)) {
      skippedCachedCount += 1;
      continue;
    }

    const existing = await cache.lookupValid(item.spec, {
      blockedWords: content.blockedWords,
    });
    if (existing) {
      completedSet.add(cacheKey);
      skippedCachedCount += 1;
      await saveCheckpoint({ completedCacheKeys: [...completedSet] });
      continue;
    }

    const generated = await service.generateForSpec({
      spec: item.spec,
      keys: item.keys,
      wordLists: content.wordLists,
      blockedWords: content.blockedWords,
      relaxations: item.relaxations,
    });

    // Ensure validated fallback texts are also cached for pre-generation readiness.
    if (generated.source === 'fallback') {
      await cache.store({
        cacheKey,
        spec: item.spec,
        text: generated.text,
        source: 'fallback',
        relaxations: generated.relaxations,
      });
    }

    completedSet.add(cacheKey);
    generatedCount += 1;
    await saveCheckpoint({ completedCacheKeys: [...completedSet] });
  }

  const nextCheckpoint = { completedCacheKeys: [...completedSet] };
  return {
    totalSpecs: candidates.length,
    generatedCount,
    skippedCachedCount,
    checkpoint: nextCheckpoint,
  };
}
