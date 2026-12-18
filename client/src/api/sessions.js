/**
 * Typed HTTP functions for starting, submitting and recovering practice sessions.
 * Request and response DTOs are validated by the shared API transport.
 */
import { toSessionPayload } from '../features/typing/engine/sessionPayload.js';
import { request } from './client.js';

/**
 * Request a server-assigned practice passage and captured rules.
 *
 * @param {string} csrfToken Authenticated write token from the current auth session.
 * @returns {Promise<object>} Validated server assignment, including its exact text.
 */
export function startPracticeSession(csrfToken, { focusKeys } = {}) {
  const body = Array.isArray(focusKeys) && focusKeys.length > 0
    ? { mode: 'practice', focusKeys }
    : { mode: 'practice' };
  return request('/sessions', {
    method: 'POST',
    csrfToken,
    body,
  });
}

/**
 * Request a server-assigned review session for weak or due keys.
 *
 * @param {string} csrfToken Authenticated write token from the current auth session.
 * @param {object} [options={}] Optional review focus parameters.
 * @param {Array<string>} [options.focusKeys] Weak or due keys to target in generated words.
 * @returns {Promise<object>} Validated server assignment for review keys.
 */
export function startReviewSession(csrfToken, { focusKeys } = {}) {
  const body = Array.isArray(focusKeys) && focusKeys.length > 0
    ? { mode: 'review', focusKeys }
    : { mode: 'review' };
  return request('/sessions', {
    method: 'POST',
    csrfToken,
    body,
  });
}

/**
 * Request a server-assigned placement assessment session.
 *
 * @param {string} csrfToken Authenticated write token from the current auth session.
 * @returns {Promise<object>} Validated server assignment for placement.
 */
export function startPlacementSession(csrfToken) {
  return request('/sessions', {
    method: 'POST',
    csrfToken,
    body: { mode: 'placement' },
  });
}

/**
 * Skip placement on the server so baseline home-row progression is unlocked.
 *
 * @param {string} csrfToken Authenticated write token from the current auth session.
 * @returns {Promise<object>} Server skip-placement acknowledgement.
 */
export function skipPlacementSession(csrfToken) {
  return request('/sessions/placement/skip', {
    method: 'POST',
    csrfToken,
    body: {},
  });
}

/**
 * Request a course lesson typing assignment within validated enrollment/lesson bounds.
 *
 * @param {string} csrfToken Authenticated write token from the current auth session.
 * @param {object} [context={}] Course assignment context.
 * @param {string} [context.enrollmentId] Owned enrollment ID.
 * @param {string} [context.lessonId] Target lesson ID.
 * @returns {Promise<object>} Validated server assignment.
 */
export function startCourseSession(csrfToken, { enrollmentId, lessonId } = {}) {
  const body =
    enrollmentId && lessonId
      ? { mode: 'lesson', enrollmentId, lessonId }
      : { mode: 'practice' };
  return request('/sessions', {
    method: 'POST',
    csrfToken,
    body,
  });
}

/**
 * Build an explicit mode launch configuration for the shared typing UI.
 * Keeps draft placement and review modes distinct from real server practice
 * without bypassing POST /sessions server mode guards (FE-17, SYS-16-23, SYS-60).
 *
 * @param {object} options
 * @param {'placement'|'review'|'lesson'|'practice'} options.mode Explicit session mode.
 * @param {string} [options.title] Human-readable session heading.
 * @param {string} [options.assignedText] English LTR passage text for the attempt.
 * @param {Array<string>} [options.targetKeys=[]] Keys targeted by placement or review.
 * @param {string} [options.courseId] Optional course scope for targeted entry checks.
 * @param {string} [options.lessonId] Optional lesson scope.
 * @param {string} [options.enrollmentId] Optional enrollment scope.
 * @returns {object} Normalized launch configuration for the shared typing runner.
 */
export function createModeLaunchConfig({
  mode,
  title,
  assignedText,
  targetKeys = [],
  courseId,
  lessonId,
  enrollmentId,
} = {}) {
  const allowedModes = new Set(['placement', 'review', 'lesson', 'practice']);
  if (!allowedModes.has(mode)) {
    throw new TypeError(`Unsupported launch mode: ${String(mode)}`);
  }

  const isPlacement = mode === 'placement';
  return {
    mode: title || (isPlacement ? 'Diagnostic Placement' : mode === 'review' ? 'Targeted Review' : 'Adaptive Practice'),
    sessionMode: mode,
    assignedText:
      assignedText ||
      (isPlacement
        ? 'asdf jkl; fdsa ;lkj fall ask lad sad flask the quick brown fox jumps over the lazy dog'
        : 'tree free refer deter reader ferret reef greet fever'),
    targetKeys: Array.isArray(targetKeys) ? targetKeys : [],
    courseId,
    lessonId,
    enrollmentId,
    // Placement never issues XP, mastery, or course completion (SYS-60).
    awardsRewards: !isPlacement,
    awardsMastery: !isPlacement,
    completesCourse: false,
  };
}


/**
 * Submit a recorder snapshot; only events and finishTimeMs are sent in the body.
 *
 * @param {string} sessionId Session ID placed in the URL, never copied into the body.
 * @param {object} recording Canonical submission or recorder snapshot with finishTime.
 * @param {string} csrfToken Authenticated write token from the current auth session.
 * @returns {Promise<object>} Validated official result computed by the server.
 */
export function submitSession(sessionId, recording, csrfToken) {
  return request(
    `/sessions/${encodeURIComponent(sessionId)}/submit`,
    {
      method: 'POST',
      csrfToken,
      body: toSessionPayload(recording),
    },
  );
}

/**
 * Abandon an active owned session without submitting scores or awarding results.
 *
 * @param {string} sessionId Session ID placed in the URL.
 * @param {string} csrfToken Authenticated write token from the current auth session.
 * @returns {Promise<object>} Validated abandonment acknowledgement.
 */
export function abandonSession(sessionId, csrfToken) {
  return request(`/sessions/${encodeURIComponent(sessionId)}/abandon`, {
    method: 'POST',
    csrfToken,
    body: {},
  });
}

/**
 * Read a session's saved assignment/result; recovery reads may be cancelled.
 *
 * @param {string} sessionId Session ID placed in the URL.
 * @param {{signal?: AbortSignal}} [options] Cancellation signal for logout/recovery.
 * @returns {Promise<object>} Validated session detail DTO.
 */
export function fetchSession(sessionId, { signal } = {}) {
  return request(`/sessions/${encodeURIComponent(sessionId)}`, { signal });
}
