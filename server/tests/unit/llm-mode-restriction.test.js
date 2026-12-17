/**
 * Unit tests enforcing Decision 0014 / updated SYS-63:
 * External LLM generation runs strictly in standalone `practice` and `review`
 * sessions, while course lessons and course-linked sessions serve deterministic
 * or authored text with zero LLM calls.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGenerationService,
  isLlmPermittedForSpec,
} from '../../src/modules/generation/service.js';

const HOME_KEYS = ['a', 's', 'd', 'f', 'j', 'k', 'l'];
const WORD_LISTS = [{ id: 'home-row', words: ['fall', 'flask', 'jaffa', 'dad', 'sad', 'ask', 'all', 'lad'] }];
const VALID_TEXT = 'jaffa fall flask jaffa dad sad ask all jaffa fall';

function makeSpec(overrides = {}) {
  return {
    version: 'spec-v1',
    mode: 'practice',
    allowedCharacters: [...HOME_KEYS, ' '],
    focusKeys: ['f', 'j'],
    focusPairs: [],
    difficulty: 1,
    length: { min: 20, max: 80, target: 45 },
    wordListIds: ['home-row'],
    course: null,
    settingsVersion: 's1',
    engineVersion: 'e1',
    contentVersion: 'c1',
    validationVersion: 'v1',
    ...overrides,
  };
}

test('isLlmPermittedForSpec allows only standalone practice and review specs', () => {
  assert.equal(isLlmPermittedForSpec(makeSpec({ mode: 'practice', course: null })), true);
  assert.equal(isLlmPermittedForSpec(makeSpec({ mode: 'review', course: null })), true);

  assert.equal(isLlmPermittedForSpec(makeSpec({ mode: 'lesson', course: null })), false);
  assert.equal(isLlmPermittedForSpec(makeSpec({ mode: 'placement', course: null })), false);
  assert.equal(
    isLlmPermittedForSpec(makeSpec({ mode: 'practice', course: { versionId: 'cv-1', lessonId: 'l-1' } })),
    false,
  );
  assert.equal(
    isLlmPermittedForSpec(makeSpec({ mode: 'review', course: { versionId: 'cv-1', lessonId: 'l-1' } })),
    false,
  );
  assert.equal(
    isLlmPermittedForSpec(makeSpec({ mode: 'lesson', course: { versionId: 'cv-1', lessonId: 'l-1' } })),
    false,
  );
});

test('GenerationService makes zero LLM calls and ignores LLM cache for lessons and course sessions', async () => {
  let llmCalls = 0;
  const service = createGenerationService({
    llmClient: {
      isConfigured: true,
      provider: 'openai',
      model: 'gpt-4o-mini',
      async generate() {
        llmCalls += 1;
        return { ok: true, text: VALID_TEXT, provider: 'openai', model: 'gpt-4o-mini', durationMs: 12 };
      },
    },
    cache: {
      async lookupValid() {
        return { cacheKey: 'k-llm', text: VALID_TEXT, source: 'llm', relaxations: [] };
      },
      async store() {},
    },
  });

  const keys = HOME_KEYS.map((key) => ({ key, weight: 1 }));

  // 1. Standalone lesson -> 0 LLM calls, skips LLM-sourced cache, uses deterministic fallback.
  const lessonResult = await service.generateForSpec({
    spec: makeSpec({ mode: 'lesson', course: null }),
    keys,
    wordLists: WORD_LISTS,
  });
  assert.equal(llmCalls, 0);
  assert.equal(lessonResult.source, 'fallback');

  // 2. Course-bound practice -> 0 LLM calls, skips LLM-sourced cache, uses deterministic fallback.
  const coursePracticeResult = await service.generateForSpec({
    spec: makeSpec({ mode: 'practice', course: { versionId: 'cv-1', lessonId: 'ftt-l2' } }),
    keys,
    wordLists: WORD_LISTS,
  });
  assert.equal(llmCalls, 0);
  assert.equal(coursePracticeResult.source, 'fallback');

  // 3. Standalone practice (no cache hit) -> LLM IS invoked.
  const standaloneService = createGenerationService({
    llmClient: {
      isConfigured: true,
      provider: 'openai',
      model: 'gpt-4o-mini',
      async generate() {
        llmCalls += 1;
        return { ok: true, text: VALID_TEXT, provider: 'openai', model: 'gpt-4o-mini', durationMs: 12 };
      },
    },
    cache: {
      async lookupValid() { return null; },
      async store() {},
    },
  });

  const practiceResult = await standaloneService.generateForSpec({
    spec: makeSpec({ mode: 'practice', course: null }),
    keys,
    wordLists: WORD_LISTS,
  });
  assert.equal(llmCalls, 1);
  assert.equal(practiceResult.source, 'llm');
  assert.equal(practiceResult.text, VALID_TEXT);
});
