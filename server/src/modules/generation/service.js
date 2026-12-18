/**
 * Bounded exercise generation orchestrator (SYS-24 through SYS-29, SYS-63).
 * Checks compatibility-validated cache first, attempts at most one bounded
 * invalid-output LLM retry within the total budget, and always falls back to
 * validated deterministic generation when LLM is unavailable, slow, or invalid.
 */
import { createLlmClient } from '../../integrations/llm/client.js';
import { HttpError } from '../../middleware/validate.js';
import { buildGenerationCacheKey, createGenerationCache } from './cache.js';
import { generateFallback } from './fallbackGenerator.js';
import { validateExerciseText } from './validator.js';

const MIN_RETRY_BUDGET_MS = 250;

/**
 * Retrieve compatible real English words from the curated word lists,
 * prioritizing words that contain the learner's focus keys.
 */
function selectGroundedWords(spec, wordLists = [], limit = 18) {
  if (!Array.isArray(wordLists) || wordLists.length === 0) {
    return [];
  }
  const allowedSet = new Set(spec.allowedCharacters ?? []);
  const focusLetters = (spec.focusKeys ?? []).filter((ch) => /^[a-z]$/i.test(ch));
  const focusSet = new Set(focusLetters);
  const candidates = [];
  const seen = new Set();

  for (const list of wordLists) {
    for (const rawWord of list.words ?? []) {
      const word = String(rawWord).toLowerCase();
      if (word.length < 2 || seen.has(word)) continue;
      const chars = [...word];
      if (!chars.every((ch) => allowedSet.has(ch))) continue;
      const focusHits = focusSet.size > 0
        ? chars.filter((ch) => focusSet.has(ch)).length
        : 0;
      seen.add(word);
      candidates.push({ word, focusHits });
    }
  }

  candidates.sort((a, b) => b.focusHits - a.focusHits || a.word.length - b.word.length);
  return candidates.slice(0, limit).map((entry) => entry.word);
}

/**
 * Decision 0014 / updated SYS-63: external LLM generation is strictly limited
 * to standalone `practice` and `review` sessions. Course lessons (`mode: 'lesson'`
 * or any session carrying `spec.course`) must use authored or deterministic
 * local text only with zero LLM calls.
 *
 * @param {object} spec Validated generation spec.
 * @returns {boolean} True only for non-course practice or review specs.
 */
export function isLlmPermittedForSpec(spec) {
  if (!spec || spec.course) {
    return false;
  }
  return spec.mode === 'practice' || spec.mode === 'review';
}

/**
 * Create the bounded generation service.
 * @param {object} [options]
 * @param {object} [options.database] Prisma client for cache and GenerationAttempt records.
 * @param {object} [options.config] Server configuration (LLM_* keys stay server-only).
 * @param {object} [options.llmClient] Optional pre-built LLM client (useful for tests).
 * @param {object} [options.cache] Optional pre-built cache adapter.
 * @param {Function} [options.now] Clock returning Date.
 * @param {Function} [options.random] Random source for fallback generation.
 * @returns {object} Generation orchestration methods.
 */
export function createGenerationService({
  database,
  config = {},
  llmClient,
  cache,
  now = () => new Date(),
  random = Math.random,
} = {}) {
  const client = llmClient ?? createLlmClient({ config, now: () => now().getTime() });
  const textCache = cache ?? createGenerationCache(database, { now });
  const totalBudgetMs = config.LLM_TOTAL_BUDGET_MS ?? 7000;

  async function recordAttempt(entry) {
    if (!database?.generationAttempt) return { id: null, ...entry };
    const created = await database.generationAttempt.create({
      data: {
        userId: entry.userId ?? null,
        sessionId: entry.sessionId ?? null,
        cacheKey: entry.cacheKey,
        provider: entry.provider,
        model: entry.model ?? null,
        attemptNumber: entry.attemptNumber,
        outcome: entry.outcome,
        durationMs: Math.max(0, Math.round(entry.durationMs ?? 0)),
        errorCode: entry.errorCode ?? null,
        relaxations: entry.relaxations ?? [],
      },
    });
    return created;
  }

  return {
    /**
     * Generate validated exercise text for an effective spec using cache ->
     * bounded LLM (with 1 invalid-output retry) -> validated fallback.
     * @param {object} params
     * @param {object} params.spec Validated generation spec from buildSpec.
     * @param {Array<object>} params.keys Weighted key entries for fallback.
     * @param {Array<object>} params.wordLists Curated word lists for fallback.
     * @param {Array<string>} [params.blockedWords] Blocked words list.
     * @param {string|null} [params.userId] Optional owner ID for attempt diagnostics.
     * @param {Array<object>} [params.relaxations] Spec-level permitted relaxations.
     * @returns {Promise<object>} Validated text, source, strategy, relaxations, and attempt IDs.
     */
    async generateForSpec({
      spec,
      keys,
      wordLists,
      blockedWords = [],
      userId = null,
      recentText = null,
      relaxations = [],
      allowLlm = true,
    }) {
      const cacheKey = buildGenerationCacheKey(spec);
      const llmAllowed = allowLlm !== false && isLlmPermittedForSpec(spec);
      const attempts = [];
      let attemptNumber = 0;

      // 1. Check compatibility-validated cache first (skipping back-to-back repeat).
      // Non-LLM specs (courses/lessons) must never reuse an LLM-sourced cache row.
      const hit = await textCache.lookupValid(spec, { blockedWords, recentText });
      if (hit && (llmAllowed || hit.source !== 'llm')) {
        attemptNumber += 1;
        const recorded = await recordAttempt({
          userId,
          cacheKey,
          provider: 'cache',
          attemptNumber,
          outcome: 'cache_hit',
          durationMs: 0,
          relaxations: [...relaxations, ...hit.relaxations],
        });
        attempts.push(recorded);
        return {
          text: hit.text,
          source: 'cache',
          strategy: hit.source,
          cacheKey,
          relaxations: [...relaxations, ...hit.relaxations],
          attempts,
        };
      }

      // 2. Bounded server-only LLM attempt with at most 1 retry on invalid_output.
      // Strictly gated to standalone practice/review sessions per Decision 0014.
      const wordBank = llmAllowed ? selectGroundedWords(spec, wordLists) : [];
      const deadlineMs = now().getTime() + totalBudgetMs;
      if (llmAllowed && client.isConfigured) {
        let feedback = [];
        for (let iteration = 0; iteration < 2; iteration += 1) {
          const remainingMs = deadlineMs - now().getTime();
          if (iteration > 0 && remainingMs < MIN_RETRY_BUDGET_MS) {
            break;
          }
          if (remainingMs <= 0) {
            break;
          }

          attemptNumber += 1;
          const response = await client.generate({
            spec,
            feedback,
            wordBank,
            timeoutMs: remainingMs,
          });

          if (!response.ok) {
            const recorded = await recordAttempt({
              userId,
              cacheKey,
              provider: response.provider,
              model: response.model,
              attemptNumber,
              outcome: response.outcome,
              durationMs: response.durationMs,
              errorCode: response.errorCode,
              relaxations,
            });
            attempts.push(recorded);
            // SYS-27: Do not retry network/timeout/rate-limit/malformed provider failures.
            break;
          }

          const allowsUppercase = (spec.allowedCharacters ?? []).some((ch) => ch >= 'A' && ch <= 'Z');
          const candidateText = allowsUppercase
            ? response.text
            : response.text.toLowerCase().trim().replace(/\s+/g, ' ');
          const validation = validateExerciseText(candidateText, spec, { blockedWords });
          if (validation.ok) {
            await textCache.store({
              cacheKey,
              spec,
              text: candidateText,
              source: 'llm',
              relaxations,
            });
            const recorded = await recordAttempt({
              userId,
              cacheKey,
              provider: response.provider,
              model: response.model,
              attemptNumber,
              outcome: 'llm_success',
              durationMs: response.durationMs,
              relaxations,
            });
            attempts.push(recorded);
            return {
              text: candidateText,
              source: 'llm',
              strategy: 'llm',
              cacheKey,
              relaxations,
              attempts,
            };
          }

          const recorded = await recordAttempt({
            userId,
            cacheKey,
            provider: response.provider,
            model: response.model,
            attemptNumber,
            outcome: 'invalid_output',
            durationMs: response.durationMs,
            errorCode: validation.errors[0]?.code ?? 'INVALID_OUTPUT',
            relaxations,
          });
          attempts.push(recorded);
          feedback = validation.errors;
        }
      } else {
        attemptNumber += 1;
        const recorded = await recordAttempt({
          userId,
          cacheKey,
          provider: client.provider ?? 'none',
          attemptNumber,
          outcome: 'no_credentials',
          durationMs: 0,
          errorCode: 'NO_CREDENTIALS',
          relaxations,
        });
        attempts.push(recorded);
      }

      // 3. Validated deterministic fallback.
      let fallback;
      try {
        fallback = generateFallback(spec, {
          keys,
          wordLists,
          blockedWords,
          random,
        });
      } catch (error) {
        throw new HttpError(503, 'CONTENT_NOT_READY', error.message);
      }

      const fallbackValidation = validateExerciseText(fallback.text, spec, { blockedWords });
      if (!fallbackValidation.ok) {
        throw new HttpError(
          503,
          'CONTENT_NOT_READY',
          `Fallback text failed validation: ${fallbackValidation.errors.map((e) => e.message).join('; ')}`,
        );
      }

      const combinedRelaxations = [...relaxations, ...fallback.relaxations];
      attemptNumber += 1;
      const recorded = await recordAttempt({
        userId,
        cacheKey,
        provider: 'fallback',
        attemptNumber,
        outcome: 'fallback_success',
        durationMs: 0,
        relaxations: combinedRelaxations,
      });
      attempts.push(recorded);

      return {
        text: fallback.text,
        source: 'fallback',
        strategy: fallback.strategy,
        cacheKey,
        relaxations: combinedRelaxations,
        attempts,
      };
    },

    /** Link recorded GenerationAttempt rows to the persisted TypingSession ID. */
    async attachSessionAttempts(attempts, sessionId) {
      if (!database?.generationAttempt || !sessionId) return;
      const ids = (attempts ?? []).map((item) => item?.id).filter(Boolean);
      if (ids.length === 0) return;
      await database.generationAttempt.updateMany({
        where: { id: { in: ids } },
        data: { sessionId },
      });
    },
  };
}
