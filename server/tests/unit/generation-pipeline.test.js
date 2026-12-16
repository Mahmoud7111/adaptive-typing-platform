/**
 * Deterministic unit tests for BE-16: cache compatibility keys, bounded LLM client,
 * single invalid-output retry, timeout/429/malformed/no-credential fallback, and secret isolation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEnvironment } from '../../src/config/env.js';
import { createLlmClient } from '../../src/integrations/llm/client.js';
import { buildGenerationPrompt } from '../../src/integrations/llm/prompts.js';
import { buildGenerationCacheKey } from '../../src/modules/generation/cache.js';
import { createGenerationService } from '../../src/modules/generation/service.js';

function baseSpec(overrides = {}) {
  return {
    mode: 'practice',
    allowedCharacters: ['a', 's', 'd', 'f', 'j', 'k', 'l', ' '],
    focusKeys: ['f', 'j'],
    focusPairs: [],
    difficulty: 1,
    length: { min: 20, max: 60, target: 40 },
    theme: null,
    wordListIds: [],
    courseVersionId: null,
    lessonId: null,
    settingsVersion: 'settings-v1',
    engineVersion: 'engine-v1',
    contentVersion: 'content-v1',
    validationVersion: 'val-v1',
    ...overrides,
  };
}

const sampleKeys = ['a', 's', 'd', 'f', 'j', 'k', 'l'].map((key) => ({ key, weight: 1 }));
const sampleWordLists = [
  {
    id: 'wl-home',
    words: ['fall', 'lass', 'sad', 'ask', 'flask', 'all', 'fad', 'lad', 'salad'],
  },
];

function createMemoryCache() {
  const storeMap = new Map();
  return {
    async lookupValid(spec, { blockedWords = [] } = {}) {
      const key = buildGenerationCacheKey(spec);
      const entry = storeMap.get(key);
      if (!entry) return null;
      if (
        entry.contentVersion !== spec.contentVersion
        || entry.validationVersion !== spec.validationVersion
        || entry.settingsVersion !== spec.settingsVersion
      ) {
        return null;
      }
      if (blockedWords.some((word) => entry.text.toLowerCase().includes(word.toLowerCase()))) {
        return null;
      }
      return entry;
    },
    async store({ cacheKey, spec, text, source, relaxations = [] }) {
      storeMap.set(cacheKey, {
        cacheKey,
        text,
        source,
        relaxations,
        contentVersion: spec.contentVersion,
        validationVersion: spec.validationVersion,
        settingsVersion: spec.settingsVersion,
      });
    },
    rawMap: storeMap,
  };
}

test('env validation supports LLM providers with safe defaults and rejects bad LLM_BASE_URL', () => {
  const valid = parseEnvironment({
    CLIENT_URL: 'http://localhost:5173',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/typeflow_dev',
    JWT_SECRET: 'a-very-long-test-secret-over-32-chars',
    LLM_PROVIDER: 'openai',
    LLM_BASE_URL: 'https://api.groq.com/openai/v1',
    LLM_MODEL: 'llama-3.1-8b-instant',
  });
  assert.equal(valid.LLM_PROVIDER, 'openai');
  assert.equal(valid.LLM_TIMEOUT_MS, 4000);

  assert.throws(
    () =>
      parseEnvironment({
        CLIENT_URL: 'http://localhost:5173',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/typeflow_dev',
        JWT_SECRET: 'a-very-long-test-secret-over-32-chars',
        LLM_BASE_URL: 'ftp://invalid.example.com',
      }),
    /LLM_BASE_URL/,
  );
});

test('cache keys reflect compatibility versions and course constraints, never UI locale or title', () => {
  const specA = baseSpec({ uiLocale: 'en', title: 'English Title' });
  const specB = baseSpec({ uiLocale: 'ar', title: 'Different Title' });
  assert.equal(buildGenerationCacheKey(specA), buildGenerationCacheKey(specB));

  assert.notEqual(
    buildGenerationCacheKey(specA),
    buildGenerationCacheKey(baseSpec({ contentVersion: 'content-v2' })),
  );
  assert.notEqual(
    buildGenerationCacheKey(specA),
    buildGenerationCacheKey(baseSpec({ validationVersion: 'val-v2' })),
  );
  assert.notEqual(
    buildGenerationCacheKey(specA),
    buildGenerationCacheKey(baseSpec({ settingsVersion: 'settings-v2' })),
  );
  assert.notEqual(
    buildGenerationCacheKey(specA),
    buildGenerationCacheKey(baseSpec({ courseVersionId: 'cv-1', lessonId: 'l-1' })),
  );
});

test('prompts exclude UI locale and secrets and include retry feedback', () => {
  const prompt = buildGenerationPrompt({
    spec: baseSpec({ uiLocale: 'ar-SA', apiKey: 'secret-token' }),
    feedback: [{ message: 'Text contained disallowed character "z"' }],
  });
  assert.equal(prompt.userPrompt.includes('secret-token'), false);
  assert.equal(prompt.userPrompt.includes('ar-SA'), false);
  assert.match(prompt.userPrompt, /disallowed character "z"/);
});

test('valid LLM response caches result and subsequent request hits cache', async () => {
  let fetchCalls = 0;
  const llmClient = createLlmClient({
    config: {
      LLM_PROVIDER: 'openai',
      LLM_API_KEY: 'sk-test-secret',
      LLM_MODEL: 'llama-3.1-8b-instant',
      LLM_BASE_URL: 'https://api.groq.com/openai/v1',
    },
    fetchImpl: async (_url, options) => {
      fetchCalls += 1;
      assert.equal(options.headers.Authorization, 'Bearer sk-test-secret');
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ text: 'fall flask jaffa jaffa jaffa jaffa jaffa' }) } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });

  const service = createGenerationService({
    config: { LLM_TOTAL_BUDGET_MS: 5000 },
    llmClient,
    cache: createMemoryCache(),
    random: () => 0.2,
  });

  const first = await service.generateForSpec({
    spec: baseSpec(),
    keys: sampleKeys,
    wordLists: sampleWordLists,
  });
  assert.equal(first.source, 'llm');
  assert.equal(fetchCalls, 1);
  assert.equal(first.attempts[0].outcome, 'llm_success');

  const second = await service.generateForSpec({
    spec: baseSpec(),
    keys: sampleKeys,
    wordLists: sampleWordLists,
  });
  assert.equal(second.source, 'cache');
  assert.equal(second.text, first.text);
  assert.equal(fetchCalls, 1);
  assert.equal(second.attempts[0].outcome, 'cache_hit');
});

test('invalid LLM output retries once with feedback, then falls back if still invalid', async () => {
  let calls = 0;
  const llmClientRecover = createLlmClient({
    config: { LLM_PROVIDER: 'gemini', LLM_API_KEY: 'gem-secret' },
    fetchImpl: async () => {
      calls += 1;
      const candidateText = calls === 1
        ? 'zzzz invalid locked chars'
        : '{"text":"fall flask jaffa jaffa jaffa jaffa jaffa"}';
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: candidateText }] } }] }),
        { status: 200 },
      );
    },
  });

  const recoverService = createGenerationService({
    llmClient: llmClientRecover,
    cache: createMemoryCache(),
  });
  const recovered = await recoverService.generateForSpec({
    spec: baseSpec(),
    keys: sampleKeys,
    wordLists: sampleWordLists,
  });
  assert.equal(recovered.source, 'llm');
  assert.equal(recovered.attempts.map((a) => a.outcome).join(','), 'invalid_output,llm_success');

  let alwaysInvalidCalls = 0;
  const llmClientFail = createLlmClient({
    config: { LLM_PROVIDER: 'openai', LLM_API_KEY: 'sk-secret' },
    fetchImpl: async () => {
      alwaysInvalidCalls += 1;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'zzzzz locked' } }] }),
        { status: 200 },
      );
    },
  });
  const fallbackService = createGenerationService({
    llmClient: llmClientFail,
    cache: createMemoryCache(),
    random: () => 0.1,
  });
  const fallenBack = await fallbackService.generateForSpec({
    spec: baseSpec(),
    keys: sampleKeys,
    wordLists: sampleWordLists,
  });
  assert.equal(alwaysInvalidCalls, 2);
  assert.equal(fallenBack.source, 'fallback');
  assert.deepEqual(
    fallenBack.attempts.map((a) => a.outcome),
    ['invalid_output', 'invalid_output', 'fallback_success'],
  );
});

test('timeout, HTTP 429 rate-limit, malformed envelope, and no-credential fallback without retry', async () => {
  const cases = [
    {
      name: 'no_credentials',
      client: createLlmClient({ config: { LLM_PROVIDER: 'none' } }),
      expectedOutcome: 'no_credentials',
    },
    {
      name: 'timeout',
      client: createLlmClient({
        config: { LLM_PROVIDER: 'openai', LLM_API_KEY: 'sk-secret', LLM_TIMEOUT_MS: 500 },
        fetchImpl: async () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          throw err;
        },
      }),
      expectedOutcome: 'timeout',
    },
    {
      name: 'rate_limited',
      client: createLlmClient({
        config: { LLM_PROVIDER: 'openai', LLM_API_KEY: 'sk-secret' },
        fetchImpl: async () => new Response('rate limited', { status: 429 }),
      }),
      expectedOutcome: 'rate_limited',
    },
    {
      name: 'malformed_response',
      client: createLlmClient({
        config: { LLM_PROVIDER: 'openai', LLM_API_KEY: 'sk-secret' },
        fetchImpl: async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
      }),
      expectedOutcome: 'malformed_response',
    },
  ];

  for (const item of cases) {
    const service = createGenerationService({
      llmClient: item.client,
      cache: createMemoryCache(),
      random: () => 0.1,
    });
    const result = await service.generateForSpec({
      spec: baseSpec(),
      keys: sampleKeys,
      wordLists: sampleWordLists,
    });
    assert.equal(result.source, 'fallback', `${item.name} must fall back`);
    assert.equal(result.attempts[0].outcome, item.expectedOutcome);
    assert.equal(result.attempts[1].outcome, 'fallback_success');
    assert.equal(JSON.stringify(result).includes('sk-secret'), false);
  }
});
