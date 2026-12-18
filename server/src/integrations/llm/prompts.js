/**
 * Pure prompt builder for bounded server-only LLM exercise generation.
 * Adapts passage style to spec.difficulty and course topic/tags while including
 * only effective constraints and optional validation feedback; never UI locale or PII.
 */
import {
  MIN_FOCUS_KEY_OCCURRENCES,
  MIN_FOCUS_PAIR_OCCURRENCES,
} from '@typeflow/shared';

const DIFFICULTY_GUIDANCE = Object.freeze({
  1: 'Style: beginner drills using short, real English words and simple everyday phrases repeating focus keys naturally.',
  2: 'Style: mixed real English words and short meaningful phrases.',
  3: 'Style: natural, cohesive multi-sentence passage or mini-story.',
});

/**
 * Build system and user prompts from a validated generation specification.
 * @param {object} params
 * @param {object} params.spec Effective generation spec from buildSpec.
 * @param {Array<{code?: string, message: string}>} [params.feedback] Validation errors for the single retry.
 * @param {Array<string>} [params.wordBank] Grounded real English words retrieved from curated word lists.
 * @returns {{systemPrompt: string, userPrompt: string}}
 */
export function buildGenerationPrompt({ spec, feedback = [], wordBank = [] }) {
  const systemPrompt = [
    'You generate English touch-typing practice passages.',
    'Return ONLY a JSON object of the form {"text":"..."} with no extra commentary.',
    'Use ONLY real English words; never output gibberish, alphabet sequences (like abc or def), or repeated single-letter strings (like ccc or cba).',
    'Obey every character, length, and focus constraint strictly.',
  ].join(' ');

  const hasUppercase = (spec.allowedCharacters ?? []).some((ch) => ch >= 'A' && ch <= 'Z');
  const lines = [
    `Mode: ${spec.mode}`,
    DIFFICULTY_GUIDANCE[spec.difficulty] ?? DIFFICULTY_GUIDANCE[1],
    `Allowed characters (JSON): ${JSON.stringify(spec.allowedCharacters ?? [])}`,
    `Use ONLY characters from Allowed characters. ${hasUppercase ? '' : 'All letters MUST be lowercase. '}No leading/trailing spaces, no double spaces, no newlines.`,
  ];

  if (spec.length) {
    lines.push(
      `Length: between ${spec.length.min} and ${spec.length.max} characters (target ${spec.length.target}).`,
    );
  }
  if (Array.isArray(spec.focusKeys) && spec.focusKeys.length > 0) {
    lines.push(
      `Focus keys (each must appear at least ${MIN_FOCUS_KEY_OCCURRENCES} times): ${spec.focusKeys.join(', ')}`,
    );
    const hasSymbolFocus = spec.focusKeys.some((key) => !/^[a-z]$/i.test(key));
    if (hasSymbolFocus) {
      lines.push(
        'Attach punctuation/symbol focus keys naturally to real English words (e.g., "word, word; word. word/word"), never to random letter sequences.',
      );
    }
  }
  if (Array.isArray(wordBank) && wordBank.length > 0) {
    lines.push(
      `Grounded real English words (prefer and combine words like these): ${wordBank.join(', ')}`,
    );
  }
  if (Array.isArray(spec.focusPairs) && spec.focusPairs.length > 0) {
    lines.push(
      `Focus pairs (each must appear at least ${MIN_FOCUS_PAIR_OCCURRENCES} times): ${spec.focusPairs.join(', ')}`,
    );
  }
  if (spec.themeId ?? spec.theme) {
    lines.push(`Theme: ${spec.themeId ?? spec.theme}`);
  }

  const courseVersionId = spec.course?.versionId ?? spec.courseVersionId;
  const lessonId = spec.course?.lessonId ?? spec.lessonId;
  const courseTopic = spec.course?.topic;
  const courseTags = spec.course?.tags;

  if (courseTopic) {
    lines.push(`Subject/Topic: ${courseTopic}`);
  }
  if (Array.isArray(courseTags) && courseTags.length > 0) {
    lines.push(`Course tags: ${courseTags.join(', ')}`);
  }
  if (courseVersionId || lessonId) {
    lines.push(
      `Course constraint context: version=${courseVersionId ?? 'none'}, lesson=${lessonId ?? 'none'}`,
    );
  }

  if (Array.isArray(feedback) && feedback.length > 0) {
    lines.push(
      `Previous attempt failed validation. Fix these issues: ${feedback.map((item) => item.message).join('; ')}`,
    );
  }

  return {
    systemPrompt,
    userPrompt: lines.join('\n'),
  };
}
