/**
 * Verifies LLM generation, validation, fallback, and Decision 0014 mode
 * boundaries (LLM allowed in standalone practice/review only; zero LLM calls
 * in course lessons) without exposing API keys.
 *
 * Usage:
 *   node server/src/scripts/verify-llm.js
 */
import { CONTENT_VALIDATION_VERSION } from '@typeflow/shared';
import { loadEnvironment, redactEnvironment } from '../config/env.js';
import { buildSpec, buildLengthWindow } from '../modules/adaptive/buildSpec.js';
import { getValidatedContent } from '../modules/generation/content.js';
import { createGenerationService } from '../modules/generation/service.js';
import { validateExerciseText } from '../modules/generation/validator.js';

async function main() {
  const config = loadEnvironment();
  const safe = redactEnvironment(config);
  const content = await getValidatedContent();
  const homeKeys = ['a', 's', 'd', 'f', 'j', 'k', 'l'];
  const practiceKeys = [...homeKeys, 'e', 'i', 'r', 't', 'n', 'o', 'u'];

  console.log(
    `[llm:verify] provider=${safe.LLM_PROVIDER} model=${config.LLM_MODEL || '(default)'} timeoutMs=${config.LLM_TIMEOUT_MS}`,
  );

  const service = createGenerationService({
    config,
    cache: {
      async lookupValid() { return null; },
      async store() {},
    },
  });

  // 1. Standalone practice (LLM permitted when configured, validated fallback otherwise)
  const practiceBuilt = buildSpec({
    mode: 'practice',
    allowedCharacters: [...practiceKeys, ' '],
    focusKeys: ['e', 'r'],
    difficulty: 1,
    length: buildLengthWindow(60),
    wordListIds: content.wordLists.map((list) => list.id),
    settingsVersion: 'verify-cli',
    engineVersion: 'teammate-migration-v1',
    contentVersion: content.version,
    validationVersion: CONTENT_VALIDATION_VERSION,
    themes: content.themes,
    wordLists: content.wordLists,
  });

  const practiceResult = await service.generateForSpec({
    spec: practiceBuilt.spec,
    keys: practiceKeys.map((key) => ({ key, weight: 1 })),
    wordLists: content.wordLists,
    blockedWords: content.blockedWords,
    relaxations: practiceBuilt.relaxations,
  });
  const practiceValid = validateExerciseText(practiceResult.text, practiceBuilt.spec, {
    blockedWords: content.blockedWords,
  });
  console.log(
    `[llm:verify] practice source=${practiceResult.source} strategy=${practiceResult.strategy} valid=${practiceValid.ok} length=${practiceResult.text.length}`,
  );
  for (const attempt of practiceResult.attempts ?? []) {
    console.log(
      `[llm:verify]   attempt #${attempt.attemptNumber}: provider=${attempt.provider} outcome=${attempt.outcome} errorCode=${attempt.errorCode ?? 'none'} durationMs=${attempt.durationMs}`,
    );
  }

  // 2. Course lesson (zero LLM calls guaranteed)
  const lessonBuilt = buildSpec({
    mode: 'lesson',
    allowedCharacters: [...homeKeys, ' '],
    focusKeys: ['a', 's'],
    difficulty: 1,
    length: buildLengthWindow(60),
    wordListIds: content.wordLists.map((list) => list.id),
    course: { versionId: 'verify-course-v1', lessonId: 'ftt-l1', topic: 'foundations' },
    settingsVersion: 'verify-cli',
    engineVersion: 'teammate-migration-v1',
    contentVersion: content.version,
    validationVersion: CONTENT_VALIDATION_VERSION,
    themes: content.themes,
    wordLists: content.wordLists,
  });

  const lessonResult = await service.generateForSpec({
    spec: lessonBuilt.spec,
    keys: homeKeys.map((key) => ({ key, weight: 1 })),
    wordLists: content.wordLists,
    blockedWords: content.blockedWords,
    relaxations: lessonBuilt.relaxations,
  });
  const lessonValid = validateExerciseText(lessonResult.text, lessonBuilt.spec, {
    blockedWords: content.blockedWords,
  });
  console.log(
    `[llm:verify] course-lesson source=${lessonResult.source} strategy=${lessonResult.strategy} valid=${lessonValid.ok} length=${lessonResult.text.length}`,
  );

  if (!practiceValid.ok || !lessonValid.ok || lessonResult.source === 'llm') {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`[llm:verify] Failed: ${error?.message ?? 'Unknown error'}`);
  process.exitCode = 1;
});
