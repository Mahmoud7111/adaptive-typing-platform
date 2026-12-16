/**
 * Unit coverage for the BE-05 content pipeline: feasibility rebuilding, the
 * common text validator, blocked-word matching, curated/drill fallback, spec
 * building and whole-bundle content validation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTENT_VALIDATION_VERSION,
  GENERATION_SPEC_VERSION,
} from '@typeflow/shared';
import { buildLengthWindow, buildSpec } from '../../src/modules/adaptive/buildSpec.js';
import { assessFeasibility } from '../../src/modules/generation/feasibility.js';
import { generateFallback, seededRandom } from '../../src/modules/generation/fallbackGenerator.js';
import { findBlockedMatches, validateExerciseText } from '../../src/modules/generation/validator.js';
import {
  clearContentCache,
  getValidatedContent,
  validateContentBundle,
} from '../../src/modules/generation/content.js';

function baseSpec(overrides = {}) {
  return {
    version: GENERATION_SPEC_VERSION,
    mode: 'practice',
    allowedCharacters: ['a', 's', 'd', 'f', 'j', 'k', 'l', ' '],
    focusKeys: [],
    focusPairs: [],
    difficulty: 1,
    length: buildLengthWindow(100),
    themeId: null,
    wordListIds: [],
    course: null,
    settingsVersion: 'test-settings',
    engineVersion: 'test-engine',
    contentVersion: 'content-v1',
    validationVersion: CONTENT_VALIDATION_VERSION,
    ...overrides,
  };
}

test('feasibility keeps a tiny one-key alphabet and its focus drill', () => {
  const result = assessFeasibility(baseSpec({
    allowedCharacters: ['a', ' '],
    focusKeys: ['a'],
    length: { target: 10, min: 8, max: 12, tolerance: 0.2 },
  }));

  assert.equal(result.ok, true);
  assert.deepEqual(result.spec.focusKeys, ['a']);
  assert.equal(result.relaxations.length, 0);
});

test('feasibility drops a focus pair that uses a locked character', () => {
  const result = assessFeasibility(baseSpec({
    allowedCharacters: ['a', 'b', ' '],
    focusPairs: [['a', 'c']],
  }));

  assert.equal(result.ok, true);
  assert.deepEqual(result.spec.focusPairs, []);
  assert.ok(result.relaxations.some(relaxation => relaxation.code === 'FOCUS_PAIR_NOT_ALLOWED'));
});

test('feasibility drops a locked focus key instead of adding it to the alphabet', () => {
  const result = assessFeasibility(baseSpec({
    allowedCharacters: ['a', ' '],
    focusKeys: ['b'],
  }));

  assert.equal(result.ok, true);
  assert.deepEqual(result.spec.focusKeys, []);
  assert.deepEqual(result.spec.allowedCharacters, ['a', ' ']);
  assert.ok(result.relaxations.some(relaxation => relaxation.code === 'FOCUS_KEY_NOT_ALLOWED'));
});

test('feasibility reduces focus when the requested length cannot hold every drill', () => {
  const result = assessFeasibility(baseSpec({
    allowedCharacters: ['a', 'b', 'c', 'd', 'e', ' '],
    focusKeys: ['a', 'b', 'c', 'd', 'e'],
    length: { target: 8, min: 5, max: 10, tolerance: 0.2 },
  }));

  assert.equal(result.ok, true);
  assert.ok(result.spec.focusKeys.length < 5);
  assert.ok(result.relaxations.some(relaxation => relaxation.code === 'FOCUS_REDUCED_FOR_LENGTH'));
});

test('feasibility includes every token separator when checking focus-pair length', () => {
  const result = assessFeasibility(baseSpec({
    allowedCharacters: ['a', 'b', ' '],
    focusKeys: ['a', 'b'],
    focusPairs: [['a', 'b']],
    length: { target: 12, min: 10, max: 14, tolerance: 0.2 },
  }));

  assert.equal(result.ok, true);
  assert.deepEqual(result.spec.focusPairs, []);
  assert.ok(result.relaxations.some(relaxation => relaxation.code === 'FOCUS_REDUCED_FOR_LENGTH'));
});

test('blocked content matches whole tokens only, case-insensitively', () => {
  assert.deepEqual(findBlockedMatches('class pass lass glass assassin', ['ass']), []);
  assert.deepEqual(findBlockedMatches('Class ASS pass', ['ass']), ['ass']);
  assert.deepEqual(findBlockedMatches('ass.', ['ass']), ['ass']);
});

test('text validation rejects locked characters, bad length and missing focus coverage', () => {
  const spec = baseSpec({
    allowedCharacters: ['a', 's', ' '],
    focusKeys: ['a', 's'],
    length: { target: 20, min: 10, max: 20, tolerance: 0.5 },
  });

  assert.equal(validateExerciseText('as as as as as', spec).ok, true);

  const lockedCharacter = validateExerciseText('at as as as as', spec);
  assert.equal(lockedCharacter.ok, false);
  assert.ok(lockedCharacter.errors.some(error => error.code === 'CHARACTER_NOT_ALLOWED'));

  const tooShort = validateExerciseText('as as', spec);
  assert.equal(tooShort.ok, false);
  assert.ok(tooShort.errors.some(error => error.code === 'LENGTH_OUT_OF_RANGE'));

  const missingFocus = validateExerciseText('aa aa aa aa aa', spec);
  assert.equal(missingFocus.ok, false);
  assert.ok(missingFocus.errors.some(error => error.code === 'FOCUS_KEY_COVERAGE'));

  const repeatedSpaces = validateExerciseText('as  as as as as', spec);
  assert.equal(repeatedSpaces.ok, false);
  assert.ok(repeatedSpaces.errors.some(error => error.code === 'INVALID_WHITESPACE'));
});

test('curated words are preferred when they can cover the focus set', async () => {
  const content = await getValidatedContent({ refresh: true });
  const homeRow = content.keyGroups.find(group => group.id === 1);
  const built = buildSpec({
    allowedCharacters: [...homeRow.keys, ' '],
    focusKeys: ['a', 's'],
    wordListIds: ['home-row'],
    contentVersion: content.version,
    themes: content.themes,
    wordLists: content.wordLists,
  });

  assert.equal(built.ok, true);
  const fallback = generateFallback(built.spec, {
    keys: homeRow.keys.map(key => ({ key, weight: 1 })),
    wordLists: content.wordLists,
    blockedWords: content.blockedWords,
    random: seededRandom(42),
  });

  assert.equal(fallback.strategy, 'curated');
  assert.equal(
    validateExerciseText(fallback.text, built.spec, { blockedWords: content.blockedWords }).ok,
    true,
  );
});

test('drills take over when curated words cannot cover the focus keys', async () => {
  const content = await getValidatedContent({ refresh: true });
  const homeRow = content.keyGroups.find(group => group.id === 1);
  const indexReach = content.keyGroups.find(group => group.id === 2);
  const allowedCharacters = [...new Set([...homeRow.keys, ...indexReach.keys, ' '])];
  const built = buildSpec({
    allowedCharacters,
    focusKeys: ['g', 'h'],
    wordListIds: ['home-row'],
    contentVersion: content.version,
    themes: content.themes,
    wordLists: content.wordLists,
  });

  assert.equal(built.ok, true);
  const fallback = generateFallback(built.spec, {
    keys: allowedCharacters.filter(key => key !== ' ').map(key => ({ key, weight: 1 })),
    wordLists: content.wordLists,
    blockedWords: content.blockedWords,
    random: seededRandom(42),
  });

  assert.equal(fallback.strategy, 'drill');
  assert.ok(fallback.relaxations.some(relaxation => relaxation.code === 'CURATED_WORDS_UNAVAILABLE'));
  assert.equal(
    validateExerciseText(fallback.text, built.spec, { blockedWords: content.blockedWords }).ok,
    true,
  );
});

test('buildSpec returns the effective spec plus recorded relaxations', () => {
  const built = buildSpec({
    allowedCharacters: ['a', 'b', ' '],
    focusKeys: ['a', 'c'],
    length: buildLengthWindow(20),
  });

  assert.equal(built.ok, true);
  assert.deepEqual(built.spec.focusKeys, ['a']);
  assert.equal(built.spec.version, GENERATION_SPEC_VERSION);
  assert.equal(built.spec.validationVersion, CONTENT_VALIDATION_VERSION);
  assert.ok(built.relaxations.some(relaxation => relaxation.code === 'FOCUS_KEY_NOT_ALLOWED'));
});

test('fallback fails closed when no valid text can fit the requested window', () => {
  const built = buildSpec({
    allowedCharacters: ['a', ' '],
    length: { target: 4, min: 4, max: 4, tolerance: 0 },
  });

  assert.equal(built.ok, true);
  assert.throws(
    () => generateFallback(built.spec, {
      keys: [{ key: 'a', weight: 1 }],
      wordLists: [],
      blockedWords: [],
      random: () => 0.5,
    }),
    error => error.code === 'CONTENT_NOT_READY',
  );
});

test('the reviewed content bundle validates and proves every group fallback', async () => {
  clearContentCache();
  const content = await getValidatedContent({ refresh: true });

  assert.equal(content.version, 'content-v1');
  assert.equal(content.keyGroups.length, 6);
  assert.equal(content.groups.length, 6);
  assert.ok(content.keyGroups.some(group => group.keys.includes(';')));
  assert.ok(content.keyGroups.some(group => group.keys.includes(',')));
  assert.ok(content.keyGroups.every(group => group.keys.every(key => key !== ' ')));

  for (const group of content.groups) {
    assert.ok(['curated', 'drill'].includes(group.strategy));
    assert.ok(group.length > 0);
  }
});

test('invalid content reports duplicate membership, missing prerequisites and blocked words', async () => {
  const content = await getValidatedContent({ refresh: true });

  const duplicateMembership = structuredClone(content.bundle);
  duplicateMembership.keyGroups[1].keys.push('a');
  const duplicateResult = validateContentBundle(duplicateMembership);
  assert.equal(duplicateResult.ok, false);
  assert.ok(duplicateResult.errors.some(error => error.code === 'DUPLICATE_KEY_MEMBERSHIP'));

  const missingPrerequisite = structuredClone(content.bundle);
  missingPrerequisite.keyGroups[0].prerequisiteId = 99;
  const prerequisiteResult = validateContentBundle(missingPrerequisite);
  assert.equal(prerequisiteResult.ok, false);
  assert.ok(prerequisiteResult.errors.some(error => error.code === 'UNKNOWN_PREREQUISITE'));

  const blockedCuratedWord = structuredClone(content.bundle);
  blockedCuratedWord.blockedWords.push('as');
  const blockedResult = validateContentBundle(blockedCuratedWord);
  assert.equal(blockedResult.ok, false);
  assert.ok(blockedResult.errors.some(error => error.code === 'BLOCKED_WORD_IN_LIST'));
});
