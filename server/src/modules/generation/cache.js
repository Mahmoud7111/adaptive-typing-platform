/**
 * Compatibility-keyed cache for validated exercise texts.
 * Cache keys bind to effective course, content, spec, settings, and validation
 * compatibility; never title or UI locale. Every hit is re-validated before use.
 */
import { createHash } from 'node:crypto';
import { validateExerciseText } from './validator.js';

export const CACHE_SCHEMA_VERSION = '1';
export const DEFAULT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Derive a deterministic SHA-256 cache key from compatibility-relevant spec fields.
 * Excludes UI locale, display titles, and user identifiers.
 * @param {object} spec Effective generation spec produced by buildSpec.
 * @returns {string} Hexadecimal SHA-256 compatibility key.
 */
export function buildGenerationCacheKey(spec) {
  const canonical = {
    cacheVersion: CACHE_SCHEMA_VERSION,
    mode: spec.mode ?? 'practice',
    allowedCharacters: [...(spec.allowedCharacters ?? [])].sort(),
    focusKeys: [...(spec.focusKeys ?? [])].sort(),
    focusPairs: [...(spec.focusPairs ?? [])].sort(),
    difficulty: spec.difficulty ?? 1,
    length: spec.length
      ? {
        min: spec.length.min,
        max: spec.length.max,
        target: spec.length.target,
      }
      : null,
    theme: spec.themeId ?? spec.theme ?? null,
    wordListIds: [...(spec.wordListIds ?? [])].sort(),
    courseVersionId: spec.course?.versionId ?? spec.courseVersionId ?? null,
    lessonId: spec.course?.lessonId ?? spec.lessonId ?? null,
    courseTopic: spec.course?.topic ?? null,
    courseTags: [...(spec.course?.tags ?? [])].sort(),
    settingsVersion: spec.settingsVersion ?? '',
    engineVersion: spec.engineVersion ?? '',
    contentVersion: spec.contentVersion ?? '',
    validationVersion: spec.validationVersion ?? '',
  };

  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/**
 * Create a PracticeText cache adapter backed by Prisma (or a no-op if unavailable).
 * @param {object} [database] Prisma client with `practiceText`.
 * @param {object} [options]
 * @param {Function} [options.now] Clock returning Date.
 * @param {number} [options.ttlMs] Cache retention duration in milliseconds.
 * @returns {object} Cache lookup and storage methods.
 */
export function createGenerationCache(
  database,
  { now = () => new Date(), ttlMs = DEFAULT_CACHE_TTL_MS } = {},
) {
  return {
    /**
     * Look up a cached text and verify expiry, version compatibility, and full
     * validation rules before returning it.
     * @param {object} spec Effective generation spec.
     * @param {{blockedWords?: string[]}} [options]
     * @returns {Promise<object|null>} Validated cache entry or null on miss/incompatibility.
     */
    async lookupValid(spec, { blockedWords = [], recentText = null } = {}) {
      const cacheKey = buildGenerationCacheKey(spec);
      if (!database?.practiceText) return null;

      const entry = await database.practiceText.findUnique({ where: { cacheKey } });
      if (!entry) return null;

      // Avoid serving the exact same passage twice in a row to the same learner.
      if (recentText && entry.text === recentText) return null;

      const currentTime = now();
      if (entry.expiresAt <= currentTime) return null;

      if (
        entry.cacheVersion !== CACHE_SCHEMA_VERSION
        || entry.contentVersion !== (spec.contentVersion ?? '')
        || entry.validationVersion !== (spec.validationVersion ?? '')
        || entry.settingsVersion !== (spec.settingsVersion ?? '')
      ) {
        return null;
      }

      const validation = validateExerciseText(entry.text, spec, { blockedWords });
      if (!validation.ok) return null;

      await database.practiceText.update({
        where: { cacheKey },
        data: { lastUsedAt: currentTime },
      });

      return {
        cacheKey,
        text: entry.text,
        source: entry.source,
        relaxations: Array.isArray(entry.relaxations) ? entry.relaxations : [],
      };
    },

    /**
     * Persist a validated generated text under its compatibility cache key.
     * @param {object} params
     * @param {string} params.cacheKey Compatibility key.
     * @param {object} params.spec Effective generation spec.
     * @param {string} params.text Validated exercise text.
     * @param {string} params.source Generation source ('llm' | 'fallback').
     * @param {Array<object>} [params.relaxations] Permitted relaxations applied.
     */
    async store({ cacheKey, spec, text, source, relaxations = [] }) {
      if (!database?.practiceText) return null;
      const currentTime = now();
      const expiresAt = new Date(currentTime.getTime() + ttlMs);
      return database.practiceText.upsert({
        where: { cacheKey },
        update: {
          text,
          source,
          specVersion: spec.specVersion ?? '1',
          contentVersion: spec.contentVersion ?? '',
          validationVersion: spec.validationVersion ?? '',
          settingsVersion: spec.settingsVersion ?? '',
          cacheVersion: CACHE_SCHEMA_VERSION,
          spec,
          relaxations,
          expiresAt,
          lastUsedAt: currentTime,
        },
        create: {
          cacheKey,
          text,
          source,
          specVersion: spec.specVersion ?? '1',
          contentVersion: spec.contentVersion ?? '',
          validationVersion: spec.validationVersion ?? '',
          settingsVersion: spec.settingsVersion ?? '',
          cacheVersion: CACHE_SCHEMA_VERSION,
          spec,
          relaxations,
          expiresAt,
          lastUsedAt: currentTime,
        },
      });
    },
  };
}
