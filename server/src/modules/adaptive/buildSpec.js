/**
 * Builds the effective exercise-generation specification from adaptive output.
 * The builder is pure: it normalizes the requested alphabet, length, focus and
 * version metadata, then asks the feasibility layer to rebuild anything that
 * cannot coexist. It never adds locked characters and records every relaxation
 * so callers can persist or report why the effective spec differs.
 */
import {
  CONTENT_VALIDATION_VERSION,
  DEFAULT_TEXT_LENGTH,
  GENERATION_SPEC_VERSION,
  LENGTH_TOLERANCE,
  generationSpecSchema,
} from '@typeflow/shared';
import { assessFeasibility, charactersOf } from '../generation/feasibility.js';

const DEFAULT_SETTINGS_VERSION = 'teammate-migration-v1';
const DEFAULT_ENGINE_VERSION = 'teammate-migration-v1';
const DEFAULT_CONTENT_VERSION = 'content-v1';

/**
 * Builds a length window around a target using the shared tolerance rule.
 * Timed modes pass an explicit window so the minimum never falls below the
 * duration-derived character requirement.
 *
 * @param {number} target Desired character count.
 * @param {number} tolerance Fractional tolerance applied to the target.
 * @returns {{target: number, min: number, max: number, tolerance: number}}
 */
export function buildLengthWindow(target, tolerance = LENGTH_TOLERANCE) {
  return {
    target,
    min: Math.max(1, Math.floor(target * (1 - tolerance))),
    max: Math.ceil(target * (1 + tolerance)),
    tolerance,
  };
}

/**
 * Creates an effective generation spec and the relaxations needed to make it
 * feasible.
 *
 * @param {object} input Provisional specification.
 * @param {string} [input.mode] Session mode represented by the spec.
 * @param {string[]|string} input.allowedCharacters Characters the learner may type.
 * @param {string[]} [input.focusKeys] Keys to reinforce at least three times.
 * @param {Array<[string, string]>} [input.focusPairs] Adjacent key pairs to reinforce.
 * @param {number} [input.difficulty] 1 (drills), 2 (mixed) or 3 (natural passages).
 * @param {{target: number, min: number, max: number, tolerance: number}} [input.length]
 * @param {string|null} [input.themeId] Theme reference resolved by the content bundle.
 * @param {string[]} [input.wordListIds] Explicit curated word-list references.
 * @param {{versionId: string, lessonId: string}|null} [input.course] Course context.
 * @param {string} [input.settingsVersion] Captured policy version.
 * @param {string} [input.engineVersion] Persisted engine version.
 * @param {string} [input.contentVersion] Content bundle version.
 * @param {string} [input.validationVersion] Validator version.
 * @param {object[]} [input.themes] Theme records used to resolve references.
 * @param {object[]} [input.wordLists] Word-list records used to check compatibility.
 * @returns {{ok: boolean, spec: object, relaxations: object[], errors: object[]}}
 */
export function buildSpec({
  mode = 'practice',
  allowedCharacters,
  focusKeys = [],
  focusPairs = [],
  difficulty = 1,
  length,
  themeId = null,
  wordListIds = [],
  course = null,
  settingsVersion = DEFAULT_SETTINGS_VERSION,
  engineVersion = DEFAULT_ENGINE_VERSION,
  contentVersion = DEFAULT_CONTENT_VERSION,
  validationVersion = CONTENT_VALIDATION_VERSION,
  themes = [],
  wordLists = [],
} = {}) {
  const normalizedLength = length ?? buildLengthWindow(DEFAULT_TEXT_LENGTH);
  const provisional = {
    version: GENERATION_SPEC_VERSION,
    mode,
    allowedCharacters: charactersOf(allowedCharacters ?? []),
    focusKeys: charactersOf(focusKeys ?? []),
    focusPairs: (focusPairs ?? []).map(pair => [...pair]),
    difficulty,
    length: normalizedLength,
    themeId,
    wordListIds: [...new Set(wordListIds ?? [])],
    course,
    settingsVersion,
    engineVersion,
    contentVersion,
    validationVersion,
  };

  const feasibility = assessFeasibility(provisional, { themes, wordLists });
  const parsed = generationSpecSchema.safeParse(feasibility.spec);
  const errors = [...feasibility.errors];
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      errors.push({
        code: 'INVALID_SPEC',
        path: issue.path.join('.') || 'spec',
        message: issue.message,
      });
    }
  }

  return {
    ok: feasibility.ok && parsed.success,
    spec: feasibility.spec,
    relaxations: feasibility.relaxations,
    errors,
  };
}
