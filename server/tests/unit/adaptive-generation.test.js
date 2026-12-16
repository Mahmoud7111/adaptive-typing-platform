/**
 * Unit tests for adaptive difficulty/speed calculation, course-tagged prompts,
 * cache key separation by difficulty/tags, and back-to-back repeat avoidance.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAdaptiveProfile } from '../../src/modules/adaptive/difficulty.js';
import { buildGenerationPrompt } from '../../src/integrations/llm/prompts.js';
import { buildGenerationCacheKey } from '../../src/modules/generation/cache.js';
import { createGenerationService } from '../../src/modules/generation/service.js';

function makeKeys(count, { accuracy = 98, avgMs = 200, status = 'mastered' } = {}) {
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  return [...letters.slice(0, count)].map((key) => ({
    key,
    accuracy,
    avgMs,
    status,
  }));
}

test('computeAdaptiveProfile scales difficulty (1 -> 2 -> 3) and length with unlocked keys, accuracy, and speed', () => {
  // Beginner with few unlocked keys -> difficulty 1
  const beginner = computeAdaptiveProfile({
    keys: makeKeys(8, { accuracy: 96, avgMs: 250, status: 'in_progress' }),
    targetWpm: 40,
  });
  assert.equal(beginner.difficulty, 1);
  assert.equal(beginner.targetLength, 75);

  // Intermediate with 14 keys and steady accuracy -> difficulty 2
  const intermediate = computeAdaptiveProfile({
    keys: makeKeys(14, { accuracy: 93, avgMs: 350, status: 'mastered' }),
    targetWpm: 40,
  });
  assert.equal(intermediate.difficulty, 2);
  assert.ok(intermediate.targetLength >= 95 && intermediate.targetLength <= 140);

  // Fast, accurate learner with full alphabet -> difficulty 3
  const advanced = computeAdaptiveProfile({
    keys: makeKeys(24, { accuracy: 97, avgMs: 220, status: 'mastered' }),
    targetWpm: 40,
  });
  assert.equal(advanced.difficulty, 3);
  assert.ok(advanced.targetLength >= 140 && advanced.targetLength <= 220);

  // Beginner course caps prose escalation even for fast learners
  const cappedByCourse = computeAdaptiveProfile({
    keys: makeKeys(24, { accuracy: 98, avgMs: 200, status: 'mastered' }),
    targetWpm: 40,
    courseLevel: 'beginner',
  });
  assert.equal(cappedByCourse.difficulty, 2);
});

test('prompts and cache keys adapt to difficulty and course subject/tags', () => {
  const specDrills = {
    mode: 'lesson',
    allowedCharacters: ['a', 's', 'd', 'f', 'j', 'k', 'l', ' '],
    focusKeys: ['f', 'j'],
    focusPairs: [],
    difficulty: 1,
    length: { min: 60, max: 90, target: 75 },
    course: { versionId: 'cv-1', lessonId: 'l-1', topic: 'foundations', tags: ['typing-basics'] },
    settingsVersion: 's1',
    engineVersion: 'e1',
    contentVersion: 'c1',
    validationVersion: 'v1',
  };
  const specStories = {
    ...specDrills,
    difficulty: 3,
    course: { versionId: 'cv-2', lessonId: 'l-2', topic: 'code_prose', tags: ['stories', 'creative-writing'] },
  };

  const drillPrompt = buildGenerationPrompt({ spec: specDrills });
  const storyPrompt = buildGenerationPrompt({ spec: specStories });
  assert.match(drillPrompt.userPrompt, /beginner drills/i);
  assert.match(drillPrompt.userPrompt, /typing-basics/);
  assert.match(storyPrompt.userPrompt, /mini-story/i);
  assert.match(storyPrompt.userPrompt, /stories, creative-writing/);

  assert.notEqual(buildGenerationCacheKey(specDrills), buildGenerationCacheKey(specStories));
});

test('cache skips back-to-back repeat when recentText matches the cached entry', async () => {
  const cachedText = 'fall flask jaffa jaffa jaffa jaffa jaffa';
  const freshText = 'fall flask sad faff faff jaffa jaffa jaffa';
  const spec = {
    mode: 'practice',
    allowedCharacters: ['a', 's', 'd', 'f', 'j', 'k', 'l', ' '],
    focusKeys: ['f', 'j'],
    focusPairs: [],
    difficulty: 1,
    length: { min: 20, max: 70, target: 45 },
    settingsVersion: 's1',
    engineVersion: 'e1',
    contentVersion: 'c1',
    validationVersion: 'v1',
  };

  let llmCalls = 0;
  const service = createGenerationService({
    llmClient: {
      isConfigured: true,
      provider: 'openai',
      model: 'test-model',
      async generate() {
        llmCalls += 1;
        return { ok: true, text: freshText, provider: 'openai', model: 'test-model', durationMs: 10 };
      },
    },
    cache: {
      async lookupValid(_spec, { recentText }) {
        if (recentText === cachedText) return null;
        return { cacheKey: 'k1', text: cachedText, source: 'llm', relaxations: [] };
      },
      async store() {},
    },
  });

  const first = await service.generateForSpec({
    spec,
    keys: ['a', 's', 'd', 'f', 'j', 'k', 'l'].map((key) => ({ key, weight: 1 })),
    wordLists: [{ id: 'wl', words: ['fall', 'flask', 'jaffa', 'sad'] }],
    recentText: null,
  });
  assert.equal(first.source, 'cache');
  assert.equal(first.text, cachedText);
  assert.equal(llmCalls, 0);

  const second = await service.generateForSpec({
    spec,
    keys: ['a', 's', 'd', 'f', 'j', 'k', 'l'].map((key) => ({ key, weight: 1 })),
    wordLists: [{ id: 'wl', words: ['fall', 'flask', 'jaffa', 'sad'] }],
    recentText: cachedText,
  });
  assert.equal(second.source, 'llm');
  assert.equal(second.text, freshText);
  assert.equal(llmCalls, 1);
});
