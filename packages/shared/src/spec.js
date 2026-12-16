/**
 * Shared content and generation-specification contracts for validated exercise
 * text. The server builds a spec from adaptive output, then applies the same
 * alphabet, length, focus-coverage and blocked-content checks to curated,
 * cached, generated and fallback text.
 */
import { z } from 'zod';
import { sessionModeSchema } from './enums.js';

export const GENERATION_SPEC_VERSION = 'generation-spec-v1';
export const CONTENT_SCHEMA_VERSION = 'content-schema-v1';
export const CONTENT_VALIDATION_VERSION = 'content-validation-v1';

export const MIN_FOCUS_KEY_OCCURRENCES = 3;
export const MIN_FOCUS_PAIR_OCCURRENCES = 2;
export const LENGTH_TOLERANCE = 0.15;
export const MAX_FOCUS_KEYS = 5;
export const MAX_FOCUS_PAIRS = 3;
export const DEFAULT_TEXT_LENGTH = 100;

/** Exercise text is English desktop QWERTY, so printable ASCII is the boundary. */
export const printableCharacterSchema = z
  .string()
  .length(1)
  .refine(
    character => character >= ' ' && character <= '~',
    'Only printable ASCII characters are supported',
  );

const keyCharacterSchema = printableCharacterSchema.refine(
  character => character !== ' ',
  'A focus key cannot be a space',
);

export const generationRelaxationCodeSchema = z.enum([
  'FOCUS_KEY_NOT_ALLOWED',
  'FOCUS_PAIR_NOT_ALLOWED',
  'FOCUS_REDUCED_FOR_LENGTH',
  'FOCUS_REDUCED_FOR_LIMIT',
  'THEME_DROPPED',
  'DIFFICULTY_LOWERED',
  'CURATED_WORDS_UNAVAILABLE',
]);

export const generationRelaxationSchema = z
  .object({
    code: generationRelaxationCodeSchema,
    detail: z.string().min(1).max(500),
  })
  .strict();

export const specLengthSchema = z
  .object({
    target: z.number().int().positive(),
    min: z.number().int().positive(),
    max: z.number().int().positive(),
    tolerance: z.number().min(0).max(1),
  })
  .strict()
  .superRefine((length, context) => {
    if (length.min > length.target || length.target > length.max) {
      context.addIssue({
        code: 'custom',
        path: ['target'],
        message: 'Length bounds must contain the target',
      });
    }
  });

export const generationCourseContextSchema = z
  .object({
    versionId: z.string().min(1),
    lessonId: z.string().min(1),
    topic: z.string().min(1).optional(),
    tags: z.array(z.string().min(1)).optional(),
  })
  .strict();

export const generationSpecSchema = z
  .object({
    version: z.literal(GENERATION_SPEC_VERSION),
    mode: sessionModeSchema,
    allowedCharacters: z.array(printableCharacterSchema).min(1),
    focusKeys: z.array(keyCharacterSchema).max(MAX_FOCUS_KEYS),
    focusPairs: z
      .array(z.tuple([keyCharacterSchema, keyCharacterSchema]))
      .max(MAX_FOCUS_PAIRS),
    difficulty: z.number().int().min(1).max(3),
    length: specLengthSchema,
    themeId: z.string().min(1).nullable(),
    wordListIds: z.array(z.string().min(1)),
    course: generationCourseContextSchema.nullable().optional(),
    settingsVersion: z.string().min(1),
    engineVersion: z.string().min(1),
    contentVersion: z.string().min(1),
    validationVersion: z.string().min(1),
  })
  .strict()
  .superRefine((spec, context) => {
    const allowed = new Set(spec.allowedCharacters);
    if (allowed.size !== spec.allowedCharacters.length) {
      context.addIssue({
        code: 'custom',
        path: ['allowedCharacters'],
        message: 'Allowed characters must be unique',
      });
    }
    if (!allowed.has(' ')) {
      context.addIssue({
        code: 'custom',
        path: ['allowedCharacters'],
        message: 'Generated exercises must explicitly allow spaces',
      });
    }
    if (spec.allowedCharacters.every(character => character === ' ')) {
      context.addIssue({
        code: 'custom',
        path: ['allowedCharacters'],
        message: 'At least one non-space character is required',
      });
    }
    if (new Set(spec.focusKeys).size !== spec.focusKeys.length) {
      context.addIssue({
        code: 'custom',
        path: ['focusKeys'],
        message: 'Focus keys must be unique',
      });
    }
    if (new Set(spec.wordListIds).size !== spec.wordListIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['wordListIds'],
        message: 'Word list references must be unique',
      });
    }
    for (const key of spec.focusKeys) {
      if (!allowed.has(key)) {
        context.addIssue({
          code: 'custom',
          path: ['focusKeys'],
          message: `Focus key ${key} is outside the allowed alphabet`,
        });
      }
    }
    const seenPairs = new Set();
    for (const [first, second] of spec.focusPairs) {
      if (first === second) {
        context.addIssue({
          code: 'custom',
          path: ['focusPairs'],
          message: 'A focus pair requires two different characters',
        });
      }
      if (!allowed.has(first) || !allowed.has(second)) {
        context.addIssue({
          code: 'custom',
          path: ['focusPairs'],
          message: 'Focus pairs must use allowed characters',
        });
      }
      const pair = `${first}${second}`;
      if (seenPairs.has(pair)) {
        context.addIssue({
          code: 'custom',
          path: ['focusPairs'],
          message: 'Focus pairs must be unique',
        });
      }
      seenPairs.add(pair);
    }
  });

export const contentWordListSchema = z
  .object({
    id: z.string().min(1).regex(/^[a-z0-9-]+$/),
    version: z.string().min(1),
    language: z.literal('en'),
    source: z.string().min(1),
    license: z.string().min(1),
    words: z.array(z.string().min(1).regex(/^[a-z]+$/)).min(1),
  })
  .strict()
  .superRefine((list, context) => {
    if (new Set(list.words).size !== list.words.length) {
      context.addIssue({
        code: 'custom',
        path: ['words'],
        message: 'Word list entries must be unique',
      });
    }
  });

export const contentThemeSchema = z
  .object({
    id: z.string().min(1).regex(/^[a-z0-9-]+$/),
    version: z.string().min(1),
    label: z.string().min(1),
    wordListIds: z.array(z.string().min(1)).min(1),
    source: z.string().min(1),
  })
  .strict()
  .superRefine((theme, context) => {
    if (new Set(theme.wordListIds).size !== theme.wordListIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['wordListIds'],
        message: 'Theme word-list references must be unique',
      });
    }
  });

export const contentKeyGroupSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().min(1),
    keys: z.array(keyCharacterSchema).min(1),
    prerequisiteId: z.number().int().positive().nullable(),
    source: z.string().min(1),
  })
  .strict()
  .superRefine((group, context) => {
    if (new Set(group.keys).size !== group.keys.length) {
      context.addIssue({
        code: 'custom',
        path: ['keys'],
        message: 'Key-group membership must be unique',
      });
    }
  });

export const contentKeyGroupsFileSchema = z
  .object({
    version: z.string().min(1),
    groups: z.array(contentKeyGroupSchema).min(1),
  })
  .strict();

export const contentThemesFileSchema = z
  .object({
    version: z.string().min(1),
    themes: z.array(contentThemeSchema),
  })
  .strict();

export const blockedWordSchema = z.string().min(1).regex(/^[a-z]+$/);

export const contentBundleSchema = z
  .object({
    version: z.string().min(1),
    keyGroups: z.array(contentKeyGroupSchema).min(1),
    themes: z.array(contentThemeSchema),
    wordLists: z.array(contentWordListSchema).min(1),
    blockedWords: z.array(blockedWordSchema),
  })
  .strict();

export const contentValidationIssueSchema = z
  .object({
    code: z.string().min(1),
    path: z.string().min(1),
    message: z.string().min(1),
  })
  .strict();

export const contentValidationGroupSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().min(1),
    strategy: z.enum(['curated', 'drill']),
    length: z.number().int().nonnegative(),
    relaxations: z.array(generationRelaxationSchema),
  })
  .strict();

export const contentValidationResultSchema = z
  .object({
    ok: z.boolean(),
    errors: z.array(contentValidationIssueSchema),
    warnings: z.array(contentValidationIssueSchema),
    groups: z.array(contentValidationGroupSchema),
  })
  .strict();
