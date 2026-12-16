/**
 * Common validation for curated, cached, generated and fallback exercise text.
 * Every source must use only allowed characters, meet the requested length,
 * cover the selected focus keys/pairs and avoid blocked whole words.
 */
import {
  MIN_FOCUS_KEY_OCCURRENCES,
  MIN_FOCUS_PAIR_OCCURRENCES,
} from '@typeflow/shared';

/**
 * Normalizes one word for whole-token blocked-content matching. Case,
 * compatibility forms, accents and non-alphanumeric separators are removed so
 * "Don't" and "dont" compare equally without turning innocent substrings such
 * as "class" into matches for "ass".
 */
export function normalizeWord(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Splits text into normalized whole tokens for blocked-content checks. */
export function tokenizeText(text) {
  return String(text)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .map(token => token.replace(/'/g, ''))
    .filter(Boolean);
}

/** Normalizes a blocked-word list into unique lowercase whole words. */
export function normalizeBlockedWords(words) {
  return [...new Set((words ?? []).map(normalizeWord).filter(Boolean))];
}

/** Returns the blocked whole words present in the text, not substrings. */
export function findBlockedMatches(text, blockedWords) {
  const blocked = new Set(normalizeBlockedWords(blockedWords));
  return [...new Set(tokenizeText(text).filter(token => blocked.has(token)))];
}

function countPair(text, first, second) {
  let count = 0;
  for (let index = 0; index < text.length - 1; index += 1) {
    if (text[index] === first && text[index + 1] === second) {
      count += 1;
    }
  }
  return count;
}

/**
 * Validates one piece of exercise text against a generation spec.
 *
 * @param {string} text Text that would be assigned to a learner.
 * @param {object} spec Effective generation spec.
 * @param {{blockedWords?: string[]}} options Normalized or raw blocked words.
 * @returns {{ok: boolean, errors: object[], metrics: object}} Structured result.
 */
export function validateExerciseText(text, spec, { blockedWords = [] } = {}) {
  const errors = [];
  const addError = (code, path, message) => errors.push({ code, path, message });

  if (typeof text !== 'string' || text.length === 0) {
    addError('EMPTY_TEXT', 'text', 'Exercise text cannot be empty');
    return {
      ok: false,
      errors,
      metrics: {
        length: 0,
        focusKeyCounts: {},
        focusPairCounts: {},
        blockedWords: [],
      },
    };
  }

  const characters = [...text];
  const allowed = new Set(spec.allowedCharacters ?? []);
  const invalidCharacters = [...new Set(characters.filter(character => !allowed.has(character)))];
  if (invalidCharacters.length) {
    addError(
      'CHARACTER_NOT_ALLOWED',
      'text',
      `Text contains characters outside the allowed alphabet: ${invalidCharacters.map(character => JSON.stringify(character)).join(', ')}`,
    );
  }

  const controlCharacters = characters.filter(character => character < ' ' && character !== ' ');
  if (controlCharacters.length) {
    addError('CONTROL_CHARACTER', 'text', 'Text contains control characters');
  }

  if (text !== text.trim()) {
    addError('EDGE_WHITESPACE', 'text', 'Exercise text cannot start or end with whitespace');
  }
  if (text.includes('  ')) {
    addError('INVALID_WHITESPACE', 'text', 'Exercise text cannot contain repeated spaces');
  }

  if (spec.length) {
    if (characters.length < spec.length.min || characters.length > spec.length.max) {
      addError(
        'LENGTH_OUT_OF_RANGE',
        'length',
        `Text length ${characters.length} is outside ${spec.length.min}–${spec.length.max}`,
      );
    }
  }

  const focusKeyCounts = {};
  for (const key of spec.focusKeys ?? []) {
    const count = characters.filter(character => character === key).length;
    focusKeyCounts[key] = count;
    if (count < MIN_FOCUS_KEY_OCCURRENCES) {
      addError(
        'FOCUS_KEY_COVERAGE',
        `focusKeys.${key}`,
        `Focus key ${key} appears ${count} times; at least ${MIN_FOCUS_KEY_OCCURRENCES} are required`,
      );
    }
  }

  const focusPairCounts = {};
  for (const [first, second] of spec.focusPairs ?? []) {
    const pair = `${first}${second}`;
    const count = countPair(text, first, second);
    focusPairCounts[pair] = count;
    if (count < MIN_FOCUS_PAIR_OCCURRENCES) {
      addError(
        'FOCUS_PAIR_COVERAGE',
        `focusPairs.${pair}`,
        `Focus pair ${pair} appears ${count} times; at least ${MIN_FOCUS_PAIR_OCCURRENCES} are required`,
      );
    }
  }

  const blockedMatches = findBlockedMatches(text, blockedWords);
  if (blockedMatches.length) {
    addError(
      'BLOCKED_CONTENT',
      'text',
      `Text contains blocked content: ${blockedMatches.join(', ')}`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    metrics: {
      length: characters.length,
      focusKeyCounts,
      focusPairCounts,
      blockedWords: blockedMatches,
    },
  };
}
