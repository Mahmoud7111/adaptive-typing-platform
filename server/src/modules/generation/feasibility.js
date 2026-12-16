/**
 * Pure feasibility checks for exercise specifications. This module answers
 * whether a requested alphabet, length, focus set, difficulty and theme can
 * coexist before any text is generated. Impossible focus items are rebuilt with
 * recorded relaxations; locked characters and coverage rules are never relaxed
 * silently.
 */
import {
  MAX_FOCUS_KEYS,
  MAX_FOCUS_PAIRS,
  MIN_FOCUS_KEY_OCCURRENCES,
  MIN_FOCUS_PAIR_OCCURRENCES,
} from '@typeflow/shared';

export const MIN_NATURAL_PASSAGE_KEYS = 12;
export const MIN_NATURAL_PASSAGE_WORDS = 20;

/** Accepts an array or string and returns its characters. */
export function charactersOf(value) {
  return Array.isArray(value) ? [...value] : [...String(value)];
}

/** Removes duplicate characters while preserving their first-seen order. */
export function uniqueCharacters(value) {
  return [...new Set(charactersOf(value))];
}

/** True when a character belongs to the printable ASCII exercise boundary. */
export function isPrintableCharacter(character) {
  return typeof character === 'string'
    && character.length === 1
    && character >= ' '
    && character <= '~';
}

/** True when every character of a word is in the allowed set. */
export function isWordCompatible(word, allowedCharacters) {
  if (typeof word !== 'string' || word.length === 0) {
    return false;
  }
  return [...word].every(character => allowedCharacters.has(character));
}

/**
 * Estimates the smallest text that can include the coverage run plus every
 * requested focus drill. The estimate is deliberately conservative so the
 * generator is never asked to fit an impossible focus set.
 */
export function minimumDrillLength(focusKeys, focusPairs, coverageKeyCount) {
  const focusCharacters = focusKeys.length * MIN_FOCUS_KEY_OCCURRENCES
    + focusPairs.length * 2 * MIN_FOCUS_PAIR_OCCURRENCES;
  const focusSeparators = focusKeys.length + focusPairs.length;
  return coverageKeyCount + focusCharacters + focusSeparators;
}

function referencedWordListIds(spec, themes, relaxations) {
  const ids = new Set(spec.wordListIds);
  if (!spec.themeId) {
    return ids;
  }
  const theme = themes.find(candidate => candidate.id === spec.themeId);
  if (!theme) {
    relaxations.push({
      code: 'THEME_DROPPED',
      detail: `Theme ${spec.themeId} is not present in the content bundle`,
    });
    return ids;
  }
  for (const wordListId of theme.wordListIds) {
    ids.add(wordListId);
  }
  return ids;
}

function compatibleWordCount(wordLists, ids, allowedCharacters) {
  return wordLists
    .filter(list => ids.has(list.id))
    .reduce((count, list) => count
      + list.words.filter(word => isWordCompatible(word, allowedCharacters)).length, 0);
}

/**
 * Rebuilds an impossible focus specification and returns the effective spec.
 * Locked characters are never added; only focus items, theme references or
 * difficulty may be reduced, and every reduction is recorded.
 *
 * @param {object} spec Provisional generation spec.
 * @param {{themes?: object[], wordLists?: object[]}} content Content records used for compatibility.
 * @returns {{ok: boolean, spec: object, relaxations: object[], errors: object[]}}
 */
export function assessFeasibility(spec, { themes = [], wordLists = [] } = {}) {
  const errors = [];
  const relaxations = [];
  const addError = (code, path, message) => errors.push({ code, path, message });

  const allowedCharacters = uniqueCharacters(spec.allowedCharacters ?? []);
  if (allowedCharacters.length !== charactersOf(spec.allowedCharacters ?? []).length) {
    addError('DUPLICATE_ALLOWED_CHARACTER', 'allowedCharacters', 'Allowed characters must be unique');
  }
  if (allowedCharacters.length === 0) {
    addError('EMPTY_ALPHABET', 'allowedCharacters', 'At least one allowed character is required');
  }
  for (const character of allowedCharacters) {
    if (!isPrintableCharacter(character)) {
      addError('INVALID_CHARACTER', 'allowedCharacters', `Character ${JSON.stringify(character)} is not printable ASCII`);
    }
  }
  if (!allowedCharacters.includes(' ')) {
    addError('SPACE_NOT_ALLOWED', 'allowedCharacters', 'Generated exercises must explicitly allow spaces');
  }
  const nonSpaceKeys = allowedCharacters.filter(character => character !== ' ');
  if (nonSpaceKeys.length === 0) {
    addError('EMPTY_ALPHABET', 'allowedCharacters', 'At least one non-space character is required');
  }

  const length = spec.length ?? {};
  if (!Number.isInteger(length.target) || length.target <= 0
    || !Number.isInteger(length.min) || length.min <= 0
    || !Number.isInteger(length.max) || length.max <= 0
    || length.min > length.target || length.target > length.max) {
    addError('INVALID_LENGTH', 'length', 'Length bounds must be positive and contain the target');
  }

  if (![1, 2, 3].includes(spec.difficulty)) {
    addError('INVALID_DIFFICULTY', 'difficulty', 'Difficulty must be 1, 2 or 3');
  }

  let focusKeys = uniqueCharacters(spec.focusKeys ?? []);
  let focusPairs = (spec.focusPairs ?? []).map(pair => [...pair]);
  if (focusKeys.length !== charactersOf(spec.focusKeys ?? []).length) {
    addError('DUPLICATE_FOCUS_KEY', 'focusKeys', 'Focus keys must be unique');
  }
  if (new Set(focusPairs.map(pair => pair.join(''))).size !== focusPairs.length) {
    addError('DUPLICATE_FOCUS_PAIR', 'focusPairs', 'Focus pairs must be unique');
  }

  if (focusKeys.length > MAX_FOCUS_KEYS) {
    const dropped = focusKeys.slice(MAX_FOCUS_KEYS);
    focusKeys = focusKeys.slice(0, MAX_FOCUS_KEYS);
    relaxations.push({
      code: 'FOCUS_REDUCED_FOR_LIMIT',
      detail: `Dropped focus keys over the limit: ${dropped.join(' ')}`,
    });
  }
  if (focusPairs.length > MAX_FOCUS_PAIRS) {
    const dropped = focusPairs.slice(MAX_FOCUS_PAIRS).map(pair => pair.join(''));
    focusPairs = focusPairs.slice(0, MAX_FOCUS_PAIRS);
    relaxations.push({
      code: 'FOCUS_REDUCED_FOR_LIMIT',
      detail: `Dropped focus pairs over the limit: ${dropped.join(' ')}`,
    });
  }

  const allowedSet = new Set(allowedCharacters);
  const lockedKeys = focusKeys.filter(key => !allowedSet.has(key));
  if (lockedKeys.length) {
    focusKeys = focusKeys.filter(key => allowedSet.has(key));
    relaxations.push({
      code: 'FOCUS_KEY_NOT_ALLOWED',
      detail: `Dropped focus keys outside the allowed alphabet: ${lockedKeys.join(' ')}`,
    });
  }
  const impossiblePairs = focusPairs.filter(([first, second]) =>
    first === second || !allowedSet.has(first) || !allowedSet.has(second));
  if (impossiblePairs.length) {
    focusPairs = focusPairs.filter(pair => !impossiblePairs.includes(pair));
    relaxations.push({
      code: 'FOCUS_PAIR_NOT_ALLOWED',
      detail: `Dropped focus pairs outside the allowed alphabet: ${impossiblePairs.map(pair => pair.join('')).join(' ')}`,
    });
  }

  if (Number.isInteger(length.max) && nonSpaceKeys.length > length.max) {
    addError(
      'ALPHABET_EXCEEDS_LENGTH',
      'length.max',
      `The coverage run needs ${nonSpaceKeys.length} characters but the maximum is ${length.max}`,
    );
  }

  if (Number.isInteger(length.max)) {
    while (focusPairs.length
      && minimumDrillLength(focusKeys, focusPairs, nonSpaceKeys.length) > length.max) {
      const dropped = focusPairs.pop();
      relaxations.push({
        code: 'FOCUS_REDUCED_FOR_LENGTH',
        detail: `Dropped focus pair ${dropped.join('')} to fit the requested length`,
      });
    }
    while (focusKeys.length
      && minimumDrillLength(focusKeys, focusPairs, nonSpaceKeys.length) > length.max) {
      const dropped = focusKeys.pop();
      relaxations.push({
        code: 'FOCUS_REDUCED_FOR_LENGTH',
        detail: `Dropped focus key ${dropped} to fit the requested length`,
      });
    }
  }

  let difficulty = spec.difficulty;
  if (difficulty > 1 && nonSpaceKeys.length < 2) {
    difficulty = 1;
    relaxations.push({
      code: 'DIFFICULTY_LOWERED',
      detail: 'A one-key alphabet can only support key drills',
    });
  }

  const wordListIds = referencedWordListIds(spec, themes, relaxations);
  const knownWordListIds = new Set(wordLists.map(list => list.id));
  for (const wordListId of wordListIds) {
    if (!knownWordListIds.has(wordListId)) {
      addError('UNKNOWN_WORD_LIST', 'wordListIds', `Word list ${wordListId} is not present in the content bundle`);
    }
  }
  const compatibleWords = compatibleWordCount(wordLists, wordListIds, allowedSet);
  if (wordListIds.size > 0 && compatibleWords === 0) {
    relaxations.push({
      code: 'CURATED_WORDS_UNAVAILABLE',
      detail: 'No referenced word list is compatible with the allowed alphabet',
    });
  }
  if (difficulty === 3
    && (nonSpaceKeys.length < MIN_NATURAL_PASSAGE_KEYS || compatibleWords < MIN_NATURAL_PASSAGE_WORDS)) {
    difficulty = 2;
    relaxations.push({
      code: 'DIFFICULTY_LOWERED',
      detail: 'The alphabet or compatible word lists cannot support natural passages',
    });
  }

  const compatibleListIds = [...wordListIds].filter(wordListId => wordLists.some(list =>
    list.id === wordListId
    && list.words.some(word => isWordCompatible(word, allowedSet))));
  const theme = spec.themeId
    ? themes.find(candidate => candidate.id === spec.themeId)
    : null;
  const themeHasCompatibleWords = theme
    ? theme.wordListIds.some(wordListId => compatibleListIds.includes(wordListId))
    : false;
  if (spec.themeId && !themeHasCompatibleWords
    && !relaxations.some(relaxation => relaxation.code === 'THEME_DROPPED')) {
    relaxations.push({
      code: 'THEME_DROPPED',
      detail: `Theme ${spec.themeId} has no compatible words for the allowed alphabet`,
    });
  }

  return {
    ok: errors.length === 0,
    spec: {
      ...spec,
      allowedCharacters,
      focusKeys,
      focusPairs,
      difficulty,
      themeId: themeHasCompatibleWords ? spec.themeId : null,
      wordListIds: compatibleListIds,
    },
    relaxations,
    errors,
  };
}
