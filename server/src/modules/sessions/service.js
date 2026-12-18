/**
 * Session service coordinating assignments, replays, official scoring and results.
 * Owns validated assignment capture and the atomic result lifecycle for every SRS mode.
 */

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { HttpError } from '../../middleware/validate.js';
import { transaction } from '../../db/transaction.js';
import {
  applyReviewOutcomes,
  ensureKeyProgress,
  updateKeyProgress,
} from '../stats/service.js';
import { updateKeyEvidence } from '../adaptive/mastery.js';
import {
  assessReviewSession,
  buildReviewText,
  selectDueReviews,
} from '../adaptive/spacedReview.js';
import { buildLengthWindow, buildSpec } from '../adaptive/buildSpec.js';
import { computeAdaptiveProfile } from '../adaptive/difficulty.js';
import { getValidatedContent, validateContentBundle } from '../generation/content.js';
import { keyWeight, selectPracticeFocus } from '../generation/fallbackGenerator.js';
import { createGenerationService } from '../generation/service.js';
import { findBlockedMatches, validateExerciseText } from '../generation/validator.js';
import { scoreSession, SCORING_VERSION } from '../scoring/scoreSession.js';
import { applySessionRewards } from '../gamification/service.js';
import { getActiveSettings } from '../settings/service.js';
import { resolveLessonAlphabet } from '../courses/progress.js';
import { createCourseRepository } from '../courses/repository.js';
import { evaluateCourseSessionEffect } from '../courses/service.js';
import {
  CONTENT_VALIDATION_VERSION,
  GENERATION_SPEC_VERSION,
  modePolicyFor,
  SESSION_MODE_POLICY_VERSION,
} from '@typeflow/shared';

const policySchema = z.object({
  accuracyGate: z.number().min(0).max(100),
  alpha: z.number().min(0).max(1),
  masteryAccuracy: z.number().min(0).max(100),
  masteryAttempts: z.number().int().positive(),
  masteryLatencySamples: z.number().int().positive(),
  masterySessions: z.number().int().positive(),
  latencyCutoffMs: z.number().positive(),
  maxKeystrokes: z.number().int().positive(),
  maxWpm: z.number().positive(),
  clockToleranceMs: z.number().nonnegative(),
  minimumRewardMs: z.number().nonnegative(),
  xpPerLevel: z.number().int().positive(),
  xpFormula: z.literal('floor(finalCorrect * rawAccuracy / 100)'),
  logRetentionDays: z.number().int().positive(),
  sessionExpiryMs: z.number().positive(),
});

/**
 * Resolves the validated content bundle used by generation. Tests may inject a
 * raw bundle; it is validated with the same rules used at startup so broken
 * content fails closed before a session is created.
 */
async function resolveContent(content) {
  if (!content) {
    return getValidatedContent();
  }
  if (content.bundle && content.keyGroups && content.groups) {
    return content;
  }
  const validation = validateContentBundle(content);
  if (!validation.ok) {
    throw new HttpError(
      503,
      'CONTENT_NOT_READY',
      `Content validation failed: ${validation.errors.map(error => error.message).join('; ')}`,
    );
  }
  return {
    version: content.version,
    bundle: content,
    keyGroups: content.keyGroups,
    themes: content.themes,
    wordLists: content.wordLists,
    blockedWords: content.blockedWords,
    groups: validation.groups,
  };
}

/**
 * Captures the effective generation contract inside persisted session rules.
 * The snapshot is intentionally private to storage; the assignment DTO remains
 * unchanged while later result review can identify its validation policy.
 */
function generationMetadata(spec, contentVersion, source, relaxations) {
  return {
    specVersion: GENERATION_SPEC_VERSION,
    contentVersion,
    validationVersion: CONTENT_VALIDATION_VERSION,
    source,
    relaxations,
    focusKeys: spec.focusKeys,
    focusPairs: spec.focusPairs,
    difficulty: spec.difficulty,
    themeId: spec.themeId,
    wordListIds: spec.wordListIds,
    length: spec.length,
  };
}

/** Creates the shared session lifecycle with injectable time, randomness and content. */
export function createSessionService({
  database,
  now = () => new Date(),
  random = Math.random,
  content = null,
  config = {},
  llmClient = null,
}) {
  const generationService = createGenerationService({
    database,
    config,
    llmClient: llmClient ?? undefined,
    now,
    random,
  });
  return {
    /**
     * Builds an assignment from current owned state and captures mode rules.
     * @param {{id: string}} user Authenticated student whose assignment is created.
     * @param {{mode: string, durationSeconds?: number}} input Validated start request.
     * @returns {Promise<object>} Server-issued assignment DTO.
     * @throws {HttpError} When policy, content, placement or review state blocks start.
     */
    async start(user, input = { mode: 'practice' }) {
      const settings = await getActiveSettings(database);
      const parsed = policySchema.safeParse(settings?.values);
      if (!parsed.success) throw new HttpError(503, 'CONTENT_NOT_READY', 'Run the development seed or review the practice policy');
      const contentBundle = await resolveContent(content);
      const effectiveNow = now();
      const startState = await transaction(database, async tx => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
        const currentUser = await tx.user.findUnique({ where: { id: user.id } });
        if (!currentUser?.isActive) throw new HttpError(401, 'UNAUTHENTICATED', 'Account unavailable');
        await ensureKeyProgress(tx, user.id);
        const allKeys = await tx.keyStat.findMany({
          where: { userId: user.id, status: { in: ['in_progress', 'mastered'] } },
          orderBy: { key: 'asc' },
        });
        const groups = await tx.keyGroup.findMany({
          where: { isActive: true },
          orderBy: { id: 'asc' },
        });
        const dueReviews = selectDueReviews(allKeys, effectiveNow);
        const recentSession = await tx.typingSession.findFirst({
          where: { userId: user.id },
          orderBy: { startedAt: 'desc' },
          select: { text: true },
        });
        let courseInfo = null;
        if (input.enrollmentId && input.lessonId) {
          const enrollment = await tx.courseEnrollment.findFirst({
            where: { id: input.enrollmentId, userId: user.id },
            include: { courseVersion: true },
          });
          if (!enrollment) {
            throw new HttpError(404, 'NOT_FOUND', 'Enrollment not found');
          }
          const units = Array.isArray(enrollment.courseVersion.units)
            ? enrollment.courseVersion.units
            : [];
          const lesson = units
            .flatMap(unit => Array.isArray(unit.lessons) ? unit.lessons : [])
            .find(item => item.id === input.lessonId);
          if (!lesson) {
            throw new HttpError(404, 'NOT_FOUND', 'Lesson not found');
          }
          const completedLessonIds = new Set(
            Array.isArray(enrollment.completedLessonIds) ? enrollment.completedLessonIds : [],
          );
          const prerequisites = Array.isArray(lesson.prerequisites)
            ? lesson.prerequisites.map(String)
            : [];
          const missingPrereqs = prerequisites.filter(id => !completedLessonIds.has(id));
          if (missingPrereqs.length > 0) {
            throw new HttpError(
              409,
              'PREREQUISITES_UNMET',
              `Lesson prerequisites are not yet completed: ${missingPrereqs.join(', ')}`,
            );
          }
          const tags = Array.isArray(enrollment.courseVersion.tags)
            ? enrollment.courseVersion.tags.map(String)
            : [];
          const keysIntroduced = Array.isArray(lesson.keysIntroduced)
            ? lesson.keysIntroduced.map(String)
            : [];
          // Resolve the lesson alphabet from its captured version snapshot only so
          // unrelated global key unlocks never silently widen course lesson exercises.
          const allowedAlphabet = resolveLessonAlphabet(lesson, enrollment.courseVersion, {
            includePriorCourseLessons: true,
            includeSpace: true,
          });
          courseInfo = {
            level: lesson.difficulty ?? enrollment.courseVersion.level,
            authoredText:
              typeof lesson.text === 'string' && lesson.text.trim()
                ? lesson.text.replace(/\s+/g, ' ').trim()
                : null,
            keysIntroduced,
            allowedAlphabet,
            courseContext: {
              enrollmentId: enrollment.id,
              courseId: enrollment.courseId,
              courseVersionId: enrollment.courseVersionId,
              versionLabel: enrollment.courseVersion.versionLabel ?? null,
              lessonId: lesson.id,
              lessonType: lesson.type ?? 'lesson',
              difficulty: lesson.difficulty ?? enrollment.courseVersion.level ?? null,
              minAccuracy:
                typeof lesson.completionCriteria?.minAccuracy === 'number'
                  ? lesson.completionCriteria.minAccuracy
                  : null,
              targetWpm:
                typeof lesson.completionCriteria?.targetWpm === 'number'
                  ? lesson.completionCriteria.targetWpm
                  : null,
              allowedAlphabet,
              keysIntroduced,
            },
            context: {
              versionId: enrollment.courseVersionId,
              lessonId: lesson.id,
              ...(enrollment.courseVersion.topic ? { topic: enrollment.courseVersion.topic } : {}),
              ...(tags.length > 0 ? { tags } : {}),
            },
          };
        }
        return {
          allKeys,
          groups,
          dueReviews,
          recentText: recentSession?.text ?? null,
          courseInfo,
          placementDone: currentUser.placementDone,
          targetWpm: currentUser.targetWpm,
          timezone: currentUser.timezone,
        };
      });
      let selectedKeys = startState.allKeys;
      let modeFields = {};
      let text;
      let generation = null;
      let sessionSource = 'fallback';
      let generatedAttempts = [];
      if (input.mode === 'placement') {
        if (startState.placementDone) {
          throw new HttpError(409, 'PLACEMENT_UNAVAILABLE', 'Placement has already been completed');
        }
        selectedKeys = [...'abcdefghijklmnopqrstuvwxyz'].map(key => ({ key, accuracy: null, avgMs: null, status: 'in_progress' }));
      } else if (input.mode === 'lesson' || (input.mode === 'practice' && startState.courseInfo)) {
        if (startState.courseInfo) {
          const statsByKey = new Map(startState.allKeys.map(row => [row.key, row]));
          const lessonChars = startState.courseInfo.allowedAlphabet.filter(ch => ch !== ' ');
          if (lessonChars.length > 0) {
            selectedKeys = lessonChars.map(
              key => statsByKey.get(key) ?? { key, accuracy: null, avgMs: null, status: 'in_progress' },
            );
          } else {
            selectedKeys = startState.allKeys;
          }
          modeFields = {
            enrollmentId: input.enrollmentId,
            lessonId: input.lessonId,
          };
        } else {
          const group = startState.groups.find(candidate => [...candidate.keys].some(key =>
            startState.allKeys.some(row => row.key === key && row.status === 'in_progress')));
          if (!group) throw new HttpError(503, 'CONTENT_NOT_READY', 'No lesson group is available');
          selectedKeys = startState.allKeys.filter(row => group.keys.includes(row.key) && row.status === 'in_progress');
          modeFields = { lessonGroupId: group.id };
        }
      } else if (input.mode === 'review') {
        const requestedFocusKeys = Array.isArray(input.focusKeys)
          ? [...new Set(input.focusKeys.map(key => key.toLowerCase()))]
          : [];
        if (requestedFocusKeys.length > 0) {
          const allowedKeySet = startState.courseInfo
            ? new Set(startState.courseInfo.allowedAlphabet.filter(ch => ch !== ' '))
            : new Set(startState.allKeys.map(row => row.key));
          const statsByKey = new Map(startState.allKeys.map(row => [row.key, row]));
          const matchedKeys = requestedFocusKeys
            .filter(key => allowedKeySet.has(key))
            .map(key => statsByKey.get(key) ?? { key, accuracy: null, avgMs: null, status: 'in_progress' });
          if (!matchedKeys.length) {
            throw new HttpError(409, 'NO_REVIEWS_DUE', 'There are no eligible keys available for review');
          }
          selectedKeys = matchedKeys;
          modeFields = {
            reviewKeys: selectedKeys.map(row => row.key),
            focusKeys: selectedKeys.map(row => row.key),
            ...(startState.courseInfo
              ? { enrollmentId: input.enrollmentId, lessonId: input.lessonId }
              : {}),
          };
        } else {
          const compatibleDueReviews = startState.courseInfo
            ? selectDueReviews(startState.dueReviews, effectiveNow, {
                allowedKeys: startState.courseInfo.allowedAlphabet.filter(ch => ch !== ' '),
              })
            : startState.dueReviews;
          if (!compatibleDueReviews.length) {
            throw new HttpError(409, 'NO_REVIEWS_DUE', 'There are no mastered keys due for review');
          }
          selectedKeys = compatibleDueReviews;
          modeFields = {
            reviewKeys: selectedKeys.map(row => row.key),
            ...(startState.courseInfo
              ? { enrollmentId: input.enrollmentId, lessonId: input.lessonId }
              : {}),
          };
        }
      }
      if (input.mode !== 'placement' && !selectedKeys.length) {
        throw new HttpError(503, 'CONTENT_NOT_READY', 'No unlocked curriculum is available');
      }
      if (input.mode === 'practice' || input.mode === 'lesson') {
        const selectedKeySet = new Set(selectedKeys.map(row => row.key));
        const requestedFocusKeys = input.mode === 'practice' && Array.isArray(input.focusKeys)
          ? [...new Set(input.focusKeys.map(key => key.toLowerCase()).filter(key => selectedKeySet.has(key)))]
          : [];
        if (requestedFocusKeys.length > 0) {
          modeFields.focusKeys = requestedFocusKeys;
        } else {
          const eligibleDueReviews = input.mode === 'practice'
            ? startState.dueReviews.filter(row => selectedKeySet.has(row.key))
            : [];
          modeFields.focusKeys = selectPracticeFocus(
            selectedKeys,
            startState.targetWpm,
            eligibleDueReviews,
          );
        }
      }
      const useGeneratedReview = input.mode === 'review' && Array.isArray(modeFields.focusKeys) && modeFields.focusKeys.length > 0;
      if (input.mode === 'review' && !useGeneratedReview) {
        // Repeated same-key runs guarantee enough observations for the review
        // gate while retaining eligible within-key latency samples.
        text = buildReviewText(selectedKeys);
      } else if (input.mode === 'placement') {
        // Deterministic hardcoded English pangram passage covering all 26 letters
        // to measure baseline WPM and per-key weaknesses without LLM calls.
        text = 'the quick brown fox jumps over the lazy dog while five boxing wizards jump quickly and pack my box with five dozen liquor jugs as bright vixens jump dozy fowl quack';
      } else {
        const reviewAllowedKeys = useGeneratedReview
          ? (startState.courseInfo
              ? startState.courseInfo.allowedAlphabet.filter(ch => ch !== ' ')
              : startState.allKeys.map(row => row.key))
          : selectedKeys.map(row => row.key);
        const allowedCharacters = [...new Set([
          ...reviewAllowedKeys,
          ...selectedKeys.map(row => row.key),
          ' ',
        ])];
        const adaptive = computeAdaptiveProfile({
          keys: selectedKeys,
          targetWpm: startState.targetWpm,
          courseLevel: startState.courseInfo?.level ?? null,
        });
        const built = buildSpec({
          mode: input.mode,
          allowedCharacters,
          focusKeys: modeFields.focusKeys ?? [],
          difficulty: adaptive.difficulty,
          length: buildLengthWindow(adaptive.targetLength),
          wordListIds: contentBundle.wordLists.map(list => list.id),
          course: startState.courseInfo?.context ?? null,
          settingsVersion: settings.id,
          engineVersion: 'teammate-migration-v1',
          contentVersion: contentBundle.version,
          validationVersion: CONTENT_VALIDATION_VERSION,
          themes: contentBundle.themes,
          wordLists: contentBundle.wordLists,
        });
        if (!built.ok) {
          throw new HttpError(
            503,
            'CONTENT_NOT_READY',
            `Generation specification is not feasible: ${built.errors.map(error => error.message).join('; ')}`,
          );
        }
        const allowLlm = (input.mode === 'practice' || useGeneratedReview) && !startState.courseInfo;
        const authoredCourseText = startState.courseInfo?.authoredText ?? null;
        if (authoredCourseText) {
          // Admin-authored lesson text is served verbatim (normalized to single spaces)
          // without LLM generation, as long as it contains only printable characters and
          // passes blocked-word moderation.
          const hasControlCharacters = [...authoredCourseText].some((ch) => {
            const code = ch.charCodeAt(0);
            return code < 32 || code === 127;
          });
          const blockedMatches = findBlockedMatches(
            authoredCourseText,
            contentBundle.blockedWords,
          );
          if (!hasControlCharacters && blockedMatches.length === 0) {
            const authoredAlphabet = [...new Set([...authoredCourseText])];
            const authoredSpec = buildSpec({
              mode: input.mode,
              allowedCharacters: authoredAlphabet,
              focusKeys: [],
              difficulty: adaptive.difficulty,
              length: {
                target: [...authoredCourseText].length,
                min: [...authoredCourseText].length,
                max: [...authoredCourseText].length,
                tolerance: 0,
              },
              wordListIds: contentBundle.wordLists.map(list => list.id),
              course: startState.courseInfo.context,
              settingsVersion: settings.id,
              engineVersion: 'teammate-migration-v1',
              contentVersion: contentBundle.version,
              validationVersion: CONTENT_VALIDATION_VERSION,
              themes: contentBundle.themes,
              wordLists: contentBundle.wordLists,
            });
            text = authoredCourseText;
            sessionSource = 'fallback';
            generatedAttempts = [];
            if (Array.isArray(modeFields.focusKeys)) {
              // Keep only focus keys that actually appear >= 3 times in the admin-authored
              // passage so the shared sessionAssignmentSchema invariant always holds.
              const authoredChars = [...authoredCourseText];
              const matchingFocusKeys = modeFields.focusKeys.filter(
                (key) => authoredChars.filter((ch) => ch === key).length >= 3,
              );
              if (matchingFocusKeys.length > 0) {
                modeFields.focusKeys = matchingFocusKeys;
              } else {
                delete modeFields.focusKeys;
              }
            }
            generation = generationMetadata(
              authoredSpec.ok ? authoredSpec.spec : built.spec,
              contentBundle.version,
              'authored',
              authoredSpec.ok ? authoredSpec.relaxations : built.relaxations,
            );
          }
        }
        if (!text) {
          const generated = await generationService.generateForSpec({
            spec: built.spec,
            keys: selectedKeys.map(row => ({
              key: row.key,
              weight: keyWeight(row, startState.targetWpm),
            })),
            wordLists: contentBundle.wordLists,
            blockedWords: contentBundle.blockedWords,
            userId: user.id,
            recentText: startState.recentText,
            relaxations: built.relaxations,
            allowLlm,
          });
          text = generated.text;
          sessionSource = generated.source;
          generatedAttempts = generated.attempts;
          generation = generationMetadata(
            built.spec,
            contentBundle.version,
            generated.strategy,
            generated.relaxations,
          );
        }
      }
      if (input.mode === 'placement' || (input.mode === 'review' && !useGeneratedReview)) {
        const fixedTextLength = [...text].length;
        const built = buildSpec({
          mode: input.mode,
          allowedCharacters: [...new Set([
            ...selectedKeys.map(row => row.key),
            ' ',
          ])],
          focusKeys: input.mode === 'review' ? modeFields.reviewKeys : [],
          difficulty: 1,
          length: {
            target: fixedTextLength,
            min: fixedTextLength,
            max: fixedTextLength,
            tolerance: 0,
          },
          settingsVersion: settings.id,
          engineVersion: 'teammate-migration-v1',
          contentVersion: contentBundle.version,
          validationVersion: CONTENT_VALIDATION_VERSION,
        });
        if (!built.ok) {
          throw new HttpError(
            503,
            'CONTENT_NOT_READY',
            `Generation specification is not feasible: ${built.errors.map(error => error.message).join('; ')}`,
          );
        }
        const validation = validateExerciseText(
          text,
          built.spec,
          { blockedWords: contentBundle.blockedWords },
        );
        if (!validation.ok) {
          throw new HttpError(
            503,
            'CONTENT_NOT_READY',
            `Assigned text failed validation: ${validation.errors.map(error => error.message).join('; ')}`,
          );
        }
        generation = generationMetadata(
          built.spec,
          contentBundle.version,
          'fixed',
          built.relaxations,
        );
      }
      const rules = {
        ...parsed.data,
        scoringVersion: SCORING_VERSION,
        targetWpm: startState.targetWpm,
        timezone: startState.timezone,
        modePolicyVersion: SESSION_MODE_POLICY_VERSION,
        maxKeystrokes: parsed.data.maxKeystrokes,
        ...modeFields,
        ...(startState.courseInfo ? { courseContext: startState.courseInfo.courseContext } : {}),
        ...(generation ? { generation } : {}),
      };
      const startedAt = effectiveNow;
      const session = await database.typingSession.create({ data: { userId: user.id, mode: input.mode, text, source: sessionSource, rules, settingsId: settings.id, startedAt,
        expiresAt: new Date(startedAt.getTime() + rules.sessionExpiryMs) } });
      await generationService.attachSessionAttempts(generatedAttempts, session.id);
      return { sessionId: session.id, mode: session.mode, text, source: session.source, issuedAt: session.startedAt, expiresAt: session.expiresAt,
        rules: {
          modePolicyVersion: SESSION_MODE_POLICY_VERSION,
          pauseAllowed: modePolicyFor(input.mode).pauseAllowed,
          eventVersion: 1,
          scoringVersion: SCORING_VERSION,
          settingsVersion: settings.id,
          targetWpm: rules.targetWpm,
          timezone: rules.timezone,
          maxKeystrokes: rules.maxKeystrokes,
          ...modeFields,
        } };
    },
    /**
     * Replays and saves one owned session result with mode-scoped learning/rewards.
     * @param {string} userId Owner UUID.
     * @param {string} sessionId Session UUID.
     * @param {{events: object[], finishTimeMs: number}} input Canonical client event log.
     * @returns {Promise<object>} Saved official result; identical retries return this value.
     * @throws {HttpError} For ownership, expiry, conflict or replay validation failures.
     */
    async submit(userId, sessionId, input) {
      const canonical = {
        events: input.events.map((event) => ({
          seq: event.seq,
          type: event.type,
          t: event.t,
          ...(event.type === 'insert' ? { char: event.char } : {}),
        })),
        finishTimeMs: input.finishTimeMs,
      };
      const payloadHash = createHash('sha256')
        .update(JSON.stringify(canonical))
        .digest('hex');

      return transaction(database, async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
        const session = await tx.typingSession.findFirst({
          where: { id: sessionId, userId },
        });
        if (!session) throw new HttpError(404, 'NOT_FOUND', 'Session not found');

        if (session.status === 'completed') {
          if (session.payloadHash !== payloadHash) {
            throw new HttpError(
              409,
              'SESSION_CONFLICT',
              'Session already has a different submission',
            );
          }
          return session.result;
        }

        const instant = now();
        if (session.status !== 'created' || session.expiresAt <= instant) {
          throw new HttpError(
            409,
            'SESSION_UNAVAILABLE',
            'Session is abandoned or expired',
          );
        }

        const rules = session.rules;
        if (
          input.events.length > rules.maxKeystrokes ||
          input.finishTimeMs >
            instant.getTime() - session.startedAt.getTime() + rules.clockToleranceMs
        ) {
          throw new HttpError(
            422,
            'INVALID_SUBMISSION',
            'Duration or event count does not match the assignment',
          );
        }

        let score;
        let modePolicy;
        try {
          modePolicy = modePolicyFor(session.mode);
          score = scoreSession({
            text: session.text,
            events: input.events,
            finishTimeMs: input.finishTimeMs,
            rules: {
              ...rules,
              mode: session.mode,
              pauseAllowed: modePolicy.pauseAllowed,
            },
          });
        } catch (error) {
          throw new HttpError(422, 'INVALID_SUBMISSION', error.message);
        }

        if (
          score.metrics.activeDurationMs < rules.minimumRewardMs ||
          score.inserts < 5 ||
          score.metrics.netWpm > rules.maxWpm ||
          score.metrics.grossWpm > rules.maxWpm
        ) {
          throw new HttpError(
            422,
            'INVALID_SUBMISSION',
            'Session is too short or exceeds the captured speed policy',
          );
        }

        const user = await tx.user.findUnique({ where: { id: userId } });
        if (!user?.isActive) {
          throw new HttpError(401, 'UNAUTHENTICATED', 'Account unavailable');
        }

        const reviewAssessment = session.mode === 'review'
          ? assessReviewSession(score.keyStats, rules.reviewKeys ?? [], rules)
          : null;
        const passed = session.mode === 'review'
          ? reviewAssessment?.passed ?? false
          : score.metrics.rawAccuracy >= rules.accuracyGate;
        const keyChanges = modePolicy.updatesLearning
          ? await updateKeyProgress(tx, userId, score.keyStats, { ...rules, passed }, instant)
          : session.mode === 'placement'
            ? await applyPlacementEvidence(tx, userId, score.keyStats, rules, instant)
            : { mastered: [], unlocked: [] };

        if (session.mode === 'review') {
          await applyReviewOutcomes(tx, userId, reviewAssessment, instant, rules);
        }
        if (session.mode === 'placement') {
          await tx.user.update({ where: { id: userId }, data: { placementDone: true } });
        }
        const reward = await applySessionRewards(tx, {
          userId,
          session,
          score,
          rules,
          modePolicy,
          instant,
        });
        let courseEffect = null;
        const boundEnrollmentId = rules.courseContext?.enrollmentId ?? rules.enrollmentId;
        const boundLessonId = rules.courseContext?.lessonId ?? rules.lessonId;
        if (boundEnrollmentId && boundLessonId && modePolicy.updatesLearning) {
          // Re-read the owned enrollment inside the per-student FOR UPDATE lock so
          // concurrent two-course or multi-lesson submissions merge losslessly and
          // roll back atomically if any persistence write fails.
          const txCourseRepo = createCourseRepository(tx);
          const enrollment = await txCourseRepo.findOwnedEnrollment(userId, boundEnrollmentId);
          if (enrollment) {
            const evaluation = evaluateCourseSessionEffect({
              enrollment,
              version: enrollment.courseVersion,
              lessonId: boundLessonId,
              courseContext: rules.courseContext ?? {},
              metrics: score.metrics,
              accuracyGate: rules.accuracyGate,
              gatePassed: session.mode === 'review' ? passed : true,
              instant,
            });
            await txCourseRepo.updateEnrollmentProgress(
              enrollment.id,
              evaluation.enrollmentUpdate,
            );
            courseEffect = evaluation.effect;
          }
        }
        const result = {
          sessionId,
          status: 'completed',
          metrics: score.metrics,
          passed,
          rewards: reward.rewards,
          xpEarned: reward.xpEarned,
          xp: reward.xp,
          level: reward.level,
          leveledUp: reward.leveledUp,
          streak: reward.streak,
          masteredKeys: keyChanges.mastered,
          unlockedKeys: keyChanges.unlocked,
          problemKeys: Object.entries(score.keyStats)
            .filter(([, stats]) => stats.errors)
            .map(([key, stats]) => ({
              key,
              errors: stats.errors,
              attempts: stats.attempts,
              avgMs: stats.timed ? stats.totalMs / stats.timed : null,
            }))
            .sort((a, b) => b.errors - a.errors)
            .slice(0, 5),
          ...(courseEffect ? { courseEffect } : {}),
        };

        await tx.typingSession.update({
          where: { id: sessionId },
          data: {
            status: 'completed',
            completedAt: instant,
            durationMs: score.metrics.activeDurationMs,
            grossWpm: score.metrics.grossWpm,
            netWpm: score.metrics.netWpm,
            rawAccuracy: score.metrics.rawAccuracy,
            finalAccuracy: score.metrics.finalAccuracy,
            xpEarned: reward.xpEarned,
            payloadHash,
            result,
            log: {
              create: {
                events: input.events,
                expiresAt: new Date(
                  instant.getTime() + rules.logRetentionDays * 86400000,
                ),
              },
            },
          },
        });

        return result;
      });
    },
    /**
     * Abandons a live session only after rechecking ownership and deadline under
     * the same per-user lock used by submission, so only one terminal path wins.
     */
    async abandon(userId, sessionId) {
      return transaction(database, async tx => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
        const session = await tx.typingSession.findFirst({
          where: { id: sessionId, userId },
        });
        const instant = now();

        if (
          !session ||
          session.status !== 'created' ||
          session.expiresAt <= instant
        ) {
          throw new HttpError(409, 'SESSION_UNAVAILABLE', 'No active owned session');
        }

        const changed = await tx.typingSession.updateMany({
          where: { id: sessionId, userId, status: 'created' },
          data: { status: 'abandoned' },
        });

        if (!changed.count) {
          throw new HttpError(409, 'SESSION_UNAVAILABLE', 'No active owned session');
        }

        return { status: 'abandoned' };
      });
    },
    /** Return a bounded newest-first history containing only the owner's sessions. */
    async history(userId) {
      return database.typingSession.findMany({
        where: { userId },
        orderBy: { startedAt: 'desc' },
        take: 100,
        select: {
          id: true,
          mode: true,
          status: true,
          netWpm: true,
          rawAccuracy: true,
          completedAt: true,
        },
      });
    },

    async get(userId, id) {
      const session = await database.typingSession.findFirst({
        where: { id, userId },
      });
      if (!session) throw new HttpError(404, 'NOT_FOUND', 'Session not found');
      return (
        session.result ?? {
          sessionId: session.id,
          status: session.status,
          mode: session.mode,
          text: session.text,
          expiresAt: session.expiresAt,
        }
      );
    },
  };
}

/** Saves placement evidence without mastering keys and skips only qualified groups. */
async function applyPlacementEvidence(tx, userId, keyStats, rules, instant) {
  const groups = await tx.keyGroup.findMany({
    where: { isActive: true },
    orderBy: { id: 'asc' },
  });
  for (const [key, sample] of Object.entries(keyStats)) {
    const row = await tx.keyStat.findUnique({ where: { userId_key: { userId, key } } });
    if (!row) continue;
    const evidence = updateKeyEvidence(row, sample, { ...rules, passed: false });
    await tx.keyStat.update({
      where: { userId_key: { userId, key } },
      data: {
        attempts: evidence.attempts,
        latencySamples: evidence.latencySamples,
        sessions: evidence.sessions,
        accuracy: evidence.accuracy,
        avgMs: evidence.avgMs,
        status: evidence.status,
        updatedAt: instant,
      },
    });
  }

  const currentStats = await tx.keyStat.findMany({ where: { userId } });
  const statusByKey = new Map(currentStats.map(row => [row.key, row.status]));
  const timingLimitMs = (60_000 / (5 * rules.targetWpm)) * 1.2;
  const unlocked = [];
  for (const group of groups) {
    if (group.prerequisiteId === null) continue;
    const prerequisite = groups.find(candidate => candidate.id === group.prerequisiteId);
    if (!prerequisite || !prerequisite.keys.split('').every(key => statusByKey.get(key) !== 'locked')) continue;
    const prerequisiteLetters = prerequisite.keys.split('').filter(key => /^[a-z]$/i.test(key));
    const demonstrated = prerequisiteLetters.length > 0 && prerequisiteLetters.every(key => {
      const sample = keyStats[key];
      return sample
        && sample.attempts >= 3
        && sample.errors === 0
        && sample.timed >= 2
        && sample.totalMs / sample.timed <= timingLimitMs;
    });
    if (!demonstrated) continue;
    for (const key of group.keys) {
      const result = await tx.keyStat.updateMany({
        where: { userId, key, status: 'locked' },
        data: { status: 'in_progress' },
      });
      if (result.count) {
        unlocked.push(key);
        statusByKey.set(key, 'in_progress');
      }
    }
  }
  return { mastered: [], unlocked };
}
