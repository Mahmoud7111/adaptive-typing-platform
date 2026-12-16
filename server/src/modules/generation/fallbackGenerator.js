/**
 * Dependable fallback generation. The existing weighted key drills are kept for
 * compatibility; the new pipeline first tries compatible curated words, then
 * constrained key/pair drills, and returns only text that passes the common
 * validator.
 */
import {
  DEFAULT_TEXT_LENGTH,
  LENGTH_TOLERANCE,
  MIN_FOCUS_KEY_OCCURRENCES,
  MIN_FOCUS_PAIR_OCCURRENCES,
} from '@typeflow/shared';
import {
  findBlockedMatches,
  normalizeBlockedWords,
  normalizeWord,
  validateExerciseText,
} from './validator.js';

export function keyWeight(row, targetWpm) {
  if (row.accuracy === null || row.avgMs === null) return 4;
  const target = 60000 / (5 * targetWpm);
  const weakness = 0.5 * Math.min(2, Math.max(0, (row.avgMs - target) / target))
    + 0.5 * Math.min(3, Math.max(0, ((100 - row.accuracy) / 100) / 0.03));
  return (1 + weakness) * (row.status === 'mastered' ? 0.5 : 1);
}

/**
 * Generates a restricted weighted passage, explicit focus drills and one
 * coverage run of every key supplied by the caller.
 * @param {Array<{key: string, weight: number}>} keys Only keys eligible in this session.
 * @param {() => number} random Explicit random source in [0, 1).
 * @param {number} wordCount Number of weighted fallback words to generate.
 * @param {{focusKeys?: string[]}} options Unique eligible keys to repeat at least three times.
 * @returns {string} Space-separated text containing no key outside the eligible set.
 * @throws {Error} If the eligible or focus alphabets are invalid.
 */
export function generatePracticeText(keys, random, wordCount = 20, { focusKeys = [] } = {}) {
  if (!keys.length || keys.some(item => item.key.length !== 1 || item.weight <= 0 || !Number.isFinite(item.weight))) throw new Error('No valid unlocked keys');
  const allowedKeys = new Set(keys.map(item => item.key));
  if (focusKeys.some(key => !allowedKeys.has(key)) || new Set(focusKeys).size !== focusKeys.length) {
    throw new Error('Focus keys must be unique members of the allowed alphabet');
  }
  const total = keys.reduce((sum, item) => sum + item.weight, 0);
  const pick = () => {
    let remaining = random() * total;
    for (const item of keys) { remaining -= item.weight; if (remaining <= 0) return item.key; }
    return keys.at(-1).key;
  };
  const words = Array.from({ length: wordCount }, () => Array.from({ length: 3 + Math.floor(random() * 3) }, pick).join(''));
  // Focus drills guarantee useful repetition while the coverage word exposes
  // every currently unlocked key during each assignment.
  words.push(...focusKeys.map(key => key.repeat(3)));
  words.push(keys.map(item => item.key).join(''));
  const text = words.join(' ');
  const allowed = new Set([...allowedKeys, ' ']);
  if ([...text].some(char => !allowed.has(char))) throw new Error('Fallback contains locked characters');
  return text;
}

/**
 * Selects a small focus set with exploration and due-review slots before filling
 * the remaining slots by the same weakness weight used for text generation.
 * @param {Array<object>} keys Per-user keys already eligible for this assignment.
 * @param {number} targetWpm Captured learner target used for latency weakness.
 * @param {Array<object>} dueReviews Mastered keys whose captured review date is due.
 * @param {number} limit Maximum selected focus keys, normally four.
 * @returns {string[]} Unique key characters to reinforce in the assignment.
 */
export function selectPracticeFocus(keys, targetWpm, dueReviews = [], limit = 4) {
  const capacity = Math.max(1, Math.min(5, limit));
  const active = keys.filter(row => row.status === 'in_progress');
  const selected = [];
  const addKey = key => {
    if (selected.length < capacity && !selected.includes(key)) selected.push(key);
  };

  const leastSampled = [...active].sort((left, right) =>
    (left.attempts ?? 0) - (right.attempts ?? 0)
    || (left.latencySamples ?? 0) - (right.latencySamples ?? 0)
    || left.key.localeCompare(right.key));
  if (leastSampled.length) addKey(leastSampled[0].key);

  const mostOverdue = [...dueReviews].sort((left, right) =>
    (left.nextReviewAt?.getTime?.() ?? Date.parse(left.nextReviewAt ?? ''))
      - (right.nextReviewAt?.getTime?.() ?? Date.parse(right.nextReviewAt ?? ''))
    || left.key.localeCompare(right.key));
  if (mostOverdue.length) addKey(mostOverdue[0].key);

  const weakest = [...active].sort((left, right) =>
    keyWeight(right, targetWpm) - keyWeight(left, targetWpm)
    || (left.attempts ?? 0) - (right.attempts ?? 0)
    || left.key.localeCompare(right.key));
  for (const row of weakest) {
    if (selected.length >= capacity) break;
    addKey(row.key);
  }

  return selected;
}

/** Returns a deterministic pseudo-random source for content validation and tests. */
export function seededRandom(seed = 0x9e3779b9) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function nextRandom(random) {
  const value = Number(random());
  if (!Number.isFinite(value)) return 0;
  return Math.min(0.999999, Math.max(0, value));
}

function normalizeLength(spec) {
  if (spec.length) return spec.length;
  const target = DEFAULT_TEXT_LENGTH;
  return {
    target,
    min: Math.max(1, Math.floor(target * (1 - LENGTH_TOLERANCE))),
    max: Math.ceil(target * (1 + LENGTH_TOLERANCE)),
    tolerance: LENGTH_TOLERANCE,
  };
}

function normalizeWeightedKeys(keys, spec) {
  const allowed = new Set((spec.allowedCharacters ?? []).filter(character => character !== ' '));
  const byKey = new Map();
  for (const item of keys ?? []) {
    const candidate = typeof item === 'string' ? { key: item, weight: 1 } : item;
    if (!candidate || typeof candidate.key !== 'string' || !allowed.has(candidate.key)) continue;
    if (byKey.has(candidate.key)) continue;
    const weight = Number.isFinite(candidate.weight) && candidate.weight > 0
      ? candidate.weight
      : 1;
    byKey.set(candidate.key, { key: candidate.key, weight });
  }
  if (byKey.size === 0) {
    for (const key of allowed) byKey.set(key, { key, weight: 1 });
  }
  return [...byKey.values()];
}

function pickWeightedKey(weightedKeys, random) {
  const total = weightedKeys.reduce((sum, item) => sum + item.weight, 0);
  let remaining = nextRandom(random) * total;
  for (const item of weightedKeys) {
    remaining -= item.weight;
    if (remaining <= 0) return item.key;
  }
  return weightedKeys.at(-1).key;
}

function makeWord(weightedKeys, random, minimum = 3, maximum = 5) {
  const length = minimum + Math.floor(nextRandom(random) * (maximum - minimum + 1));
  return Array.from({ length }, () => pickWeightedKey(weightedKeys, random)).join('');
}

function shuffle(items, random) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(nextRandom(random) * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function compatibleCuratedWords(spec, wordLists, blockedWords) {
  const allowed = new Set(spec.allowedCharacters ?? []);
  const blocked = new Set(normalizeBlockedWords(blockedWords));
  const selected = spec.wordListIds?.length
    ? wordLists.filter(list => spec.wordListIds.includes(list.id))
    : wordLists;
  const words = [];
  const seen = new Set();
  for (const list of selected) {
    for (const word of list.words ?? []) {
      if (seen.has(word)) continue;
      if (![...word].every(character => allowed.has(character))) continue;
      if (blocked.has(normalizeWord(word))) continue;
      seen.add(word);
      words.push(word);
    }
  }
  return words;
}

function buildCuratedText(spec, curatedWords, random) {
  if (curatedWords.length === 0) return null;
  const length = normalizeLength(spec);
  const allowedKeys = (spec.allowedCharacters ?? []).filter(character => character !== ' ');
  // The coverage token guarantees every unlocked character appears even when
  // the reviewed word list does not happen to use it. Focus coverage is left to
  // the common validator, which falls back to drills when words cannot cover it.
  const coverageToken = allowedKeys.join('');
  if (!coverageToken || coverageToken.length > length.max) return null;
  const pool = shuffle(curatedWords, random);
  const tokens = [coverageToken];
  let textLength = coverageToken.length;
  let cursor = 0;
  let attempts = 0;
  const attemptLimit = Math.max(pool.length * 4, Math.ceil(length.min / 3) + pool.length);
  while (textLength < length.min && attempts < attemptLimit) {
    const word = pool[cursor % pool.length];
    cursor += 1;
    attempts += 1;
    const nextLength = textLength + 1 + word.length;
    if (nextLength > length.max) continue;
    tokens.push(word);
    textLength = nextLength;
  }
  if (textLength < length.min || textLength > length.max) return null;
  return tokens.join(' ');
}

function buildDrillText(spec, weightedKeys, random, blockedWords, maxAttempts) {
  const length = normalizeLength(spec);
  const coreTokens = [];
  for (const key of spec.focusKeys ?? []) {
    coreTokens.push(key.repeat(MIN_FOCUS_KEY_OCCURRENCES));
  }
  for (const [first, second] of spec.focusPairs ?? []) {
    coreTokens.push(`${first}${second}`.repeat(MIN_FOCUS_PAIR_OCCURRENCES));
  }
  const coverageToken = (spec.allowedCharacters ?? [])
    .filter(character => character !== ' ')
    .join('');
  if (!coverageToken) return null;

  const tokens = [...coreTokens, coverageToken];
  let textLength = tokens.join(' ').length;
  if (textLength > length.max) return null;

  // Long timed passages need proportionally more words than short lessons, so
  // the attempt budget scales with the requested minimum length.
  const attemptLimit = Math.max(maxAttempts * 20, Math.ceil(length.min / 3) + 50);
  let attempts = 0;
  while (textLength < length.min && attempts < attemptLimit) {
    attempts += 1;
    const word = makeWord(weightedKeys, random);
    if (findBlockedMatches(word, blockedWords).length) continue;
    const nextLength = textLength + 1 + word.length;
    if (nextLength > length.max) {
      const shortWord = makeWord(weightedKeys, random, 3, 3);
      if (findBlockedMatches(shortWord, blockedWords).length) continue;
      if (textLength + 1 + shortWord.length > length.max) continue;
      tokens.push(shortWord);
      textLength += 1 + shortWord.length;
      continue;
    }
    tokens.push(word);
    textLength = nextLength;
  }

  if (textLength < length.min) return null;
  while (textLength > length.max && tokens.length > coreTokens.length + 1) {
    const removed = tokens.pop();
    textLength -= 1 + removed.length;
  }
  if (textLength < length.min || textLength > length.max) return null;
  return tokens.join(' ');
}

/**
 * Produces validated fallback text for a feasible specification.
 *
 * @param {object} spec Effective generation spec, normally from buildSpec().
 * @param {{keys?: Array<{key: string, weight: number}|string>, wordLists?: object[], blockedWords?: string[], random?: () => number, maxAttempts?: number}} options
 * @returns {{text: string, strategy: 'curated'|'drill', relaxations: object[]}}
 * @throws {Error} When no valid text can be produced without relaxing locked characters or blocked content.
 */
export function generateFallback(spec, {
  keys = [],
  wordLists = [],
  blockedWords = [],
  random = Math.random,
  maxAttempts = 20,
} = {}) {
  const effectiveSpec = {
    ...spec,
    length: normalizeLength(spec),
  };
  const weightedKeys = normalizeWeightedKeys(keys, effectiveSpec);
  if (weightedKeys.length === 0) {
    const error = new Error('No eligible keys are available for fallback generation');
    error.code = 'CONTENT_NOT_READY';
    throw error;
  }

  const relaxations = [];
  const curatedWords = compatibleCuratedWords(effectiveSpec, wordLists, blockedWords);
  if (curatedWords.length === 0) {
    relaxations.push({
      code: 'CURATED_WORDS_UNAVAILABLE',
      detail: 'No compatible curated words are available for the allowed alphabet',
    });
  } else {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const text = buildCuratedText(effectiveSpec, curatedWords, random);
      if (!text) break;
      const validation = validateExerciseText(text, effectiveSpec, { blockedWords });
      if (validation.ok) {
        return { text, strategy: 'curated', relaxations };
      }
    }
    relaxations.push({
      code: 'CURATED_WORDS_UNAVAILABLE',
      detail: 'Compatible curated words did not satisfy the requested focus and length constraints',
    });
  }

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const text = buildDrillText(effectiveSpec, weightedKeys, random, blockedWords, maxAttempts);
    if (!text) continue;
    const validation = validateExerciseText(text, effectiveSpec, { blockedWords });
    if (validation.ok) {
      return { text, strategy: 'drill', relaxations };
    }
  }

  const error = new Error('No validated fallback text could be generated for the requested specification');
  error.code = 'CONTENT_NOT_READY';
  error.details = { focusKeys: effectiveSpec.focusKeys, length: effectiveSpec.length };
  throw error;
}
