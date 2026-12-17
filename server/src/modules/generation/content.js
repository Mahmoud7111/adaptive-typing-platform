/**
 * Loads, validates and caches the reviewed content bundle that feeds exercise
 * generation. Validation covers file schemas, cross-file versions, references,
 * prerequisite cycles, duplicate key membership, blocked words and a real
 * fallback run for every active lesson group. Invalid content never becomes
 * available to session starts or seeding.
 */
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTENT_SCHEMA_VERSION,
  CONTENT_VALIDATION_VERSION,
  blockedWordSchema,
  contentBundleSchema,
  contentKeyGroupsFileSchema,
  contentThemesFileSchema,
  contentWordListSchema,
} from '@typeflow/shared';
import { buildSpec } from '../adaptive/buildSpec.js';
import { generateFallback, seededRandom } from './fallbackGenerator.js';
import { validateExerciseText } from './validator.js';

export const contentDirectory = fileURLToPath(
  new URL('../../../prisma/content/', import.meta.url),
);

const contentCache = new Map();

/** Raised when the content bundle cannot safely be activated. */
export class ContentValidationError extends Error {
  constructor(errors, warnings = []) {
    super('Content bundle validation failed');
    this.name = 'ContentValidationError';
    this.code = 'CONTENT_NOT_READY';
    this.errors = errors;
    this.warnings = warnings;
  }
}

function addIssue(issues, code, issuePath, message) {
  issues.push({ code, path: issuePath, message });
}

function zodIssues(prefix, error) {
  return error.issues.map(issue => ({
    code: 'SCHEMA',
    path: issue.path.length ? `${prefix}.${issue.path.join('.')}` : prefix,
    message: issue.message,
  }));
}

function dedupeIssues(issues) {
  const seen = new Set();
  return issues.filter(issue => {
    const key = `${issue.code}|${issue.path}|${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function readJson(filePath, issues, label) {
  try {
    const contents = await readFile(filePath, 'utf8');
    return JSON.parse(contents);
  } catch (error) {
    addIssue(issues, 'CONTENT_READ_ERROR', label, `Could not read ${label}: ${error.message}`);
    return null;
  }
}

/**
 * Reads every content file without throwing on schema errors so the validation
 * command can report all problems at once. The returned bundle is partial when
 * a file is missing or malformed.
 *
 * @param {string} directory Content directory containing keygroups.json, themes.json,
 *   wordlists/*.json and blocked-words.txt.
 * @returns {Promise<{bundle: object, errors: object[]}>}
 */
export async function loadContentBundle(directory = contentDirectory) {
  const errors = [];
  const fileVersions = [];

  const keyGroupsRaw = await readJson(path.join(directory, 'keygroups.json'), errors, 'keygroups.json');
  let keyGroupsFile = null;
  if (keyGroupsRaw) {
    const parsed = contentKeyGroupsFileSchema.safeParse(keyGroupsRaw);
    if (parsed.success) {
      keyGroupsFile = parsed.data;
      fileVersions.push(['keygroups.json', parsed.data.version]);
    } else {
      errors.push(...zodIssues('keygroups.json', parsed.error));
    }
  }

  const themesRaw = await readJson(path.join(directory, 'themes.json'), errors, 'themes.json');
  let themesFile = null;
  if (themesRaw) {
    const parsed = contentThemesFileSchema.safeParse(themesRaw);
    if (parsed.success) {
      themesFile = parsed.data;
      fileVersions.push(['themes.json', parsed.data.version]);
    } else {
      errors.push(...zodIssues('themes.json', parsed.error));
    }
  }

  const wordLists = [];
  const wordListFiles = [];
  try {
    const entries = await readdir(path.join(directory, 'wordlists'), { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        wordListFiles.push(entry.name);
      }
    }
    wordListFiles.sort();
  } catch (error) {
    addIssue(errors, 'CONTENT_READ_ERROR', 'wordlists', `Could not read wordlists: ${error.message}`);
  }
  if (wordListFiles.length === 0) {
    addIssue(errors, 'NO_WORD_LISTS', 'wordlists', 'At least one reviewed word list is required');
  }
  for (const file of wordListFiles) {
    const raw = await readJson(path.join(directory, 'wordlists', file), errors, `wordlists/${file}`);
    if (!raw) continue;
    const parsed = contentWordListSchema.safeParse(raw);
    if (parsed.success) {
      wordLists.push(parsed.data);
      fileVersions.push([`wordlists/${file}`, parsed.data.version]);
    } else {
      errors.push(...zodIssues(`wordlists/${file}`, parsed.error));
    }
  }

  const blockedWords = [];
  try {
    const contents = await readFile(path.join(directory, 'blocked-words.txt'), 'utf8');
    const lines = contents
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line.length > 0 && !line.startsWith('#'));
    for (const [index, line] of lines.entries()) {
      const parsed = blockedWordSchema.safeParse(line);
      if (parsed.success) {
        blockedWords.push(parsed.data);
      } else {
        addIssue(
          errors,
          'INVALID_BLOCKED_WORD',
          `blocked-words.txt:${index + 1}`,
          `Blocked words must be lowercase letters: ${JSON.stringify(line)}`,
        );
      }
    }
  } catch (error) {
    addIssue(errors, 'CONTENT_READ_ERROR', 'blocked-words.txt', `Could not read blocked words: ${error.message}`);
  }

  const version = keyGroupsFile?.version ?? 'unknown';
  const distinctVersions = new Set(fileVersions.map(([, fileVersion]) => fileVersion));
  if (distinctVersions.size > 1) {
    addIssue(
      errors,
      'CONTENT_VERSION_MISMATCH',
      'version',
      `Content files must share one version: ${fileVersions.map(([file, fileVersion]) => `${file}=${fileVersion}`).join(', ')}`,
    );
  }

  return {
    bundle: {
      version,
      keyGroups: keyGroupsFile?.groups ?? [],
      themes: themesFile?.themes ?? [],
      wordLists,
      blockedWords,
    },
    errors: dedupeIssues(errors),
  };
}

function findPrerequisiteCycle(keyGroups) {
  const byId = new Map(keyGroups.map(group => [group.id, group]));
  const state = new Map();
  const stack = [];

  function visit(id) {
    if (!byId.has(id)) return null;
    const status = state.get(id) ?? 0;
    if (status === 1) {
      const start = stack.indexOf(id);
      return [...stack.slice(start), id];
    }
    if (status === 2) return null;
    state.set(id, 1);
    stack.push(id);
    const prerequisiteId = byId.get(id).prerequisiteId;
    if (prerequisiteId !== null && prerequisiteId !== undefined) {
      const cycle = visit(prerequisiteId);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(id, 2);
    return null;
  }

  for (const group of keyGroups) {
    const cycle = visit(group.id);
    if (cycle) return cycle;
  }
  return null;
}

function groupAlphabet(keyGroups, groupId) {
  const byId = new Map(keyGroups.map(group => [group.id, group]));
  const visited = new Set();
  const keys = [];
  let current = byId.get(groupId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    for (const key of current.keys) {
      if (!keys.includes(key)) keys.push(key);
    }
    current = current.prerequisiteId ? byId.get(current.prerequisiteId) : null;
  }
  return keys;
}

function chooseTheme(themes, wordLists, allowedCharacters, focusKeys) {
  let bestThemeId = null;
  let bestScore = -1;
  for (const theme of themes) {
    const compatibleWords = theme.wordListIds
      .flatMap(wordListId => wordLists.find(list => list.id === wordListId)?.words ?? [])
      .filter(word => [...word].every(character => allowedCharacters.has(character)));
    if (compatibleWords.length === 0) continue;
    const score = focusKeys.filter(key => compatibleWords.some(word => word.includes(key))).length;
    if (score > bestScore) {
      bestThemeId = theme.id;
      bestScore = score;
    }
  }
  return bestThemeId;
}

function validateGroupFallback(group, context) {
  const { keyGroups, themes, wordLists, blockedWords, bundleVersion } = context;
  const errors = [];
  const alphabet = groupAlphabet(keyGroups, group.id);
  if (alphabet.length === 0) {
    addIssue(errors, 'EMPTY_GROUP_ALPHABET', `groups.${group.id}`, 'A lesson group must contain at least one key');
    return { errors, result: null };
  }

  const allowedCharacters = [...alphabet, ' '];
  const allowedSet = new Set(allowedCharacters);
  const focusKeys = group.keys.slice(0, 2);
  const themeId = chooseTheme(themes, wordLists, allowedSet, focusKeys);
  const built = buildSpec({
    mode: 'lesson',
    allowedCharacters,
    focusKeys,
    difficulty: 1,
    themeId,
    wordListIds: themeId ? [] : wordLists.map(list => list.id),
    contentVersion: bundleVersion,
    themes,
    wordLists,
  });
  if (!built.ok) {
    for (const issue of built.errors) {
      addIssue(errors, issue.code, `groups.${group.id}.${issue.path}`, issue.message);
    }
    return { errors, result: null };
  }

  try {
    const fallback = generateFallback(built.spec, {
      keys: alphabet.map(key => ({ key, weight: 1 })),
      wordLists,
      blockedWords,
      random: seededRandom(1000 + group.id),
      maxAttempts: 20,
      requireFullCoverage: true,
    });
    const validation = validateExerciseText(fallback.text, built.spec, { blockedWords });
    if (!validation.ok) {
      for (const issue of validation.errors) {
        addIssue(errors, issue.code, `groups.${group.id}.${issue.path}`, issue.message);
      }
      return { errors, result: null };
    }
    const missingKeys = alphabet.filter(key => !fallback.text.includes(key));
    if (missingKeys.length) {
      addIssue(
        errors,
        'GROUP_COVERAGE',
        `groups.${group.id}.text`,
        `Fallback text does not include every unlocked key: ${missingKeys.join(' ')}`,
      );
      return { errors, result: null };
    }
    return {
      errors,
      result: {
        id: group.id,
        name: group.name,
        strategy: fallback.strategy,
        length: fallback.text.length,
        relaxations: [...built.relaxations, ...fallback.relaxations],
      },
    };
  } catch (error) {
    addIssue(
      errors,
      error.code ?? 'FALLBACK_FAILED',
      `groups.${group.id}`,
      error.message,
    );
    return { errors, result: null };
  }
}

/**
 * Validates a content bundle in memory, including a real fallback run for every
 * lesson group. The function never throws for content problems; callers decide
 * whether to report or reject.
 *
 * @param {object} bundle Parsed content bundle.
 * @returns {{ok: boolean, errors: object[], warnings: object[], groups: object[]}}
 */
export function validateContentBundle(bundle) {
  const errors = [];
  const warnings = [];
  const groups = [];

  const schema = contentBundleSchema.safeParse(bundle);
  if (!schema.success) {
    errors.push(...zodIssues('bundle', schema.error));
  }

  const keyGroups = Array.isArray(bundle?.keyGroups) ? bundle.keyGroups : [];
  const themes = Array.isArray(bundle?.themes) ? bundle.themes : [];
  const wordLists = Array.isArray(bundle?.wordLists) ? bundle.wordLists : [];
  const blockedWords = Array.isArray(bundle?.blockedWords) ? bundle.blockedWords : [];

  const groupIds = new Set();
  for (const group of keyGroups) {
    if (groupIds.has(group.id)) {
      addIssue(errors, 'DUPLICATE_GROUP_ID', `keyGroups.${group.id}`, `Duplicate lesson group id ${group.id}`);
    }
    groupIds.add(group.id);
  }

  const keyMembership = new Map();
  for (const group of keyGroups) {
    for (const key of group.keys ?? []) {
      if (keyMembership.has(key)) {
        addIssue(
          errors,
          'DUPLICATE_KEY_MEMBERSHIP',
          `keyGroups.${group.id}.keys`,
          `Key ${key} belongs to groups ${keyMembership.get(key)} and ${group.id}`,
        );
      } else {
        keyMembership.set(key, group.id);
      }
    }
  }

  for (const group of keyGroups) {
    if (group.prerequisiteId !== null && group.prerequisiteId !== undefined && !groupIds.has(group.prerequisiteId)) {
      addIssue(
        errors,
        'UNKNOWN_PREREQUISITE',
        `keyGroups.${group.id}.prerequisiteId`,
        `Prerequisite group ${group.prerequisiteId} does not exist`,
      );
    }
  }

  const cycle = findPrerequisiteCycle(keyGroups);
  if (cycle) {
    addIssue(
      errors,
      'PREREQUISITE_CYCLE',
      'keyGroups',
      `Prerequisite cycle: ${cycle.join(' -> ')}`,
    );
  }

  const themeIds = new Set();
  const wordListIds = new Set(wordLists.map(list => list.id));
  for (const theme of themes) {
    if (themeIds.has(theme.id)) {
      addIssue(errors, 'DUPLICATE_THEME_ID', `themes.${theme.id}`, `Duplicate theme id ${theme.id}`);
    }
    themeIds.add(theme.id);
    for (const wordListId of theme.wordListIds ?? []) {
      if (!wordListIds.has(wordListId)) {
        addIssue(
          errors,
          'UNKNOWN_WORD_LIST',
          `themes.${theme.id}.wordListIds`,
          `Theme ${theme.id} references missing word list ${wordListId}`,
        );
      }
    }
  }

  const wordListIdCounts = new Map();
  for (const list of wordLists) {
    wordListIdCounts.set(list.id, (wordListIdCounts.get(list.id) ?? 0) + 1);
  }
  for (const [id, count] of wordListIdCounts) {
    if (count > 1) {
      addIssue(errors, 'DUPLICATE_WORD_LIST_ID', `wordLists.${id}`, `Duplicate word list id ${id}`);
    }
  }

  const blockedCounts = new Map();
  for (const word of blockedWords) {
    blockedCounts.set(word, (blockedCounts.get(word) ?? 0) + 1);
  }
  for (const [word, count] of blockedCounts) {
    if (count > 1) {
      addIssue(errors, 'DUPLICATE_BLOCKED_WORD', 'blockedWords', `Duplicate blocked word ${word}`);
    }
  }

  const blockedSet = new Set(blockedWords);
  for (const list of wordLists) {
    for (const [index, word] of (list.words ?? []).entries()) {
      if (blockedSet.has(word)) {
        addIssue(
          errors,
          'BLOCKED_WORD_IN_LIST',
          `wordLists.${list.id}.words.${index}`,
          `Curated word ${word} is also blocked`,
        );
      }
    }
  }

  const context = {
    keyGroups,
    themes,
    wordLists,
    blockedWords,
    bundleVersion: bundle?.version ?? 'unknown',
  };
  for (const group of keyGroups) {
    const { errors: groupErrors, result } = validateGroupFallback(group, context);
    errors.push(...groupErrors);
    if (result) {
      groups.push(result);
    }
  }

  const uniqueErrors = dedupeIssues(errors);
  const uniqueWarnings = dedupeIssues(warnings);
  return {
    ok: uniqueErrors.length === 0,
    errors: uniqueErrors,
    warnings: uniqueWarnings,
    groups,
  };
}

/**
 * Returns the validated content bundle, loading it once per directory unless a
 * refresh is requested. Invalid content raises ContentValidationError so session
 * starts fail closed with CONTENT_NOT_READY.
 *
 * @param {{directory?: string, refresh?: boolean}} [options]
 * @returns {Promise<object>} Validated content with bundle records and group fallback proof.
 * @throws {ContentValidationError} When any content or fallback check fails.
 */
export async function getValidatedContent({ directory = contentDirectory, refresh = false } = {}) {
  const cacheKey = path.resolve(directory);
  if (!refresh && contentCache.has(cacheKey)) {
    return contentCache.get(cacheKey);
  }

  const { bundle, errors: loadErrors } = await loadContentBundle(directory);
  const validation = validateContentBundle(bundle);
  const errors = dedupeIssues([...loadErrors, ...validation.errors]);
  if (errors.length > 0) {
    throw new ContentValidationError(errors, validation.warnings);
  }

  const result = {
    version: bundle.version,
    schemaVersion: CONTENT_SCHEMA_VERSION,
    validationVersion: CONTENT_VALIDATION_VERSION,
    bundle,
    keyGroups: bundle.keyGroups,
    themes: bundle.themes,
    wordLists: bundle.wordLists,
    blockedWords: bundle.blockedWords,
    groups: validation.groups,
    warnings: validation.warnings,
  };
  contentCache.set(cacheKey, result);
  return result;
}

/**
 * Validates an in-memory content bundle using the same `validateContentBundle`
 * pipeline as the filesystem importer and builds a canonical cached snapshot.
 *
 * @param {object} bundle Candidate content bundle.
 * @returns {object} Validated content snapshot ready for activation/caching.
 * @throws {ContentValidationError} When any schema, graph, blocked-word, or fallback check fails.
 */
export function buildValidatedContentSnapshot(bundle) {
  const validation = validateContentBundle(bundle);
  if (!validation.ok) {
    throw new ContentValidationError(validation.errors, validation.warnings);
  }

  return {
    version: bundle.version,
    schemaVersion: CONTENT_SCHEMA_VERSION,
    validationVersion: CONTENT_VALIDATION_VERSION,
    bundle,
    keyGroups: bundle.keyGroups,
    themes: bundle.themes,
    wordLists: bundle.wordLists,
    blockedWords: bundle.blockedWords,
    groups: validation.groups,
    warnings: validation.warnings,
  };
}

/**
 * Replaces the in-process validated content cache entry for a directory after
 * an admin content activation passes all shared validation checks.
 *
 * @param {object} snapshot Snapshot returned by `buildValidatedContentSnapshot`.
 * @param {string} [directory=contentDirectory] Target content directory key.
 * @returns {object} The stored snapshot.
 */
export function setCachedValidatedContent(snapshot, directory = contentDirectory) {
  const cacheKey = path.resolve(directory);
  contentCache.set(cacheKey, snapshot);
  return snapshot;
}

/** Clears the in-process content cache; used by tests and explicit reloads. */
export function clearContentCache() {
  contentCache.clear();
}
