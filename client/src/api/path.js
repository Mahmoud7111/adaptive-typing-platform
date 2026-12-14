/**
 * Keyboard learning path, draft placement eligibility, course entry checks,
 * and due-review API client (FE-17, SYS-16-23, SYS-60-61).
 *
 * Real API boundary: GET /path reads server-owned keyboard/key evidence.
 * Draft fixture boundary: placement, entry checks, and due reviews fall back
 * to explicit development fixtures until backend policy gates (BE-06/08/13) land.
 */
import { request, ApiError } from './client.js';
import {
  pathResponseSchema,
  placementStateSchema,
  courseEntryCheckSchema,
  reviewQueueResponseSchema,
} from '@typeflow/shared';

// Optional AbortSignal lets the query owner cancel an in-flight read.
export const fetchLearningPath = ({ signal } = {}) =>
  request('/path', { signal, responseSchema: pathResponseSchema });

// Owner-scoped in-memory placement state so skipped/completed placement never repeats on login.
const placementMemoryByOwner = new Map();
let activePlacementScenario = 'novice'; // 'novice' | 'skipped' | 'reused_evidence' | 'targeted_check' | 'completed' | 'error'
let activeReviewScenario = 'weak_review'; // 'weak_review' | 'insufficient_coverage' | 'empty' | 'error'

/** Configure active reviewer scenario for placement & entry-check verification. */
export function setPlacementScenario(scenario) {
  activePlacementScenario = scenario;
  placementMemoryByOwner.clear();
}

export function getPlacementScenario() {
  return activePlacementScenario;
}

/** Configure active reviewer scenario for due-review & insufficient-evidence verification. */
export function setReviewScenario(scenario) {
  activeReviewScenario = scenario;
}

export function getReviewScenario() {
  return activeReviewScenario;
}

/** Reset all in-memory placement/review fixture state to clean defaults. */
export function resetPlacementReviewFixtureState() {
  placementMemoryByOwner.clear();
  activePlacementScenario = 'novice';
  activeReviewScenario = 'weak_review';
}

function buildPlacementFixture(ownerId) {
  if (placementMemoryByOwner.has(ownerId)) {
    return placementMemoryByOwner.get(ownerId);
  }

  switch (activePlacementScenario) {
    case 'skipped':
      return {
        status: 'skipped',
        hasPrompted: true,
        shouldPromptOnLogin: false,
        provisionalLevel: 'beginner',
        recommendedStart: 'Home Row Foundations (Unit 1, Lesson 1)',
        reason:
          'You declined optional placement. Approved beginner entry is open; advanced prerequisites remain locked until earned through official lessons or a later diagnostic.',
        approvedBeginnerEntry: true,
        unlocksAdvancedPrerequisites: false,
        awardsRewards: false,
        awardsMastery: false,
        completesCourse: false,
        targetKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'],
        samplePassage: 'asdf jkl; fdsa ;lkj ask lad fall sad flask',
      };
    case 'reused_evidence':
      return {
        status: 'reused_evidence',
        hasPrompted: true,
        shouldPromptOnLogin: false,
        provisionalLevel: 'intermediate',
        recommendedStart: 'Top Row & Vowel Integration (Unit 3, Lesson 1)',
        reason:
          'Compatible shared keyboard evidence already verifies home-row accuracy (96%+ across recent sessions). Placement does not need to repeat on login.',
        approvedBeginnerEntry: true,
        unlocksAdvancedPrerequisites: false,
        awardsRewards: false,
        awardsMastery: false,
        completesCourse: false,
        targetKeys: ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
        samplePassage: 'quiet power write route upper outer tower',
      };
    case 'targeted_check':
      return {
        status: 'targeted_check',
        hasPrompted: true,
        shouldPromptOnLogin: false,
        provisionalLevel: 'beginner',
        recommendedStart: 'Targeted Entry Check: Bottom Row & Punctuation',
        reason:
          'Shared evidence is strong on home row but sparse on bottom-row symbols. Take a short targeted check or begin from the approved beginner entry.',
        approvedBeginnerEntry: true,
        unlocksAdvancedPrerequisites: false,
        awardsRewards: false,
        awardsMastery: false,
        completesCourse: false,
        targetKeys: ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.'],
        samplePassage: 'zinc box cave vine barn moon, calm. next',
      };
    case 'completed':
      return {
        status: 'completed',
        hasPrompted: true,
        shouldPromptOnLogin: false,
        provisionalLevel: 'intermediate',
        recommendedStart: 'Index Reaches & Rhythm Drills (Unit 2, Lesson 1)',
        reason:
          'Initial diagnostic completed. Your provisional recommendation is recorded without awarding XP, key mastery, or course completion. Placement will not repeat on future logins.',
        approvedBeginnerEntry: true,
        unlocksAdvancedPrerequisites: false,
        awardsRewards: false,
        awardsMastery: false,
        completesCourse: false,
        targetKeys: ['g', 'h', 't', 'y'],
        samplePassage: 'high light fight night tight right sight',
      };
    case 'novice':
    default:
      return {
        status: 'eligible',
        hasPrompted: false,
        shouldPromptOnLogin: true,
        provisionalLevel: null,
        recommendedStart: 'Optional First-Entry Placement or Beginner Home Row',
        reason:
          'New learner with no prior key evidence yet. Take an optional short diagnostic to estimate a starting point, or skip straight into approved beginner entry.',
        approvedBeginnerEntry: true,
        unlocksAdvancedPrerequisites: false,
        awardsRewards: false,
        awardsMastery: false,
        completesCourse: false,
        targetKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'],
        samplePassage: 'asdf jkl; fdsa ;lkj fall ask lad sad flask half dash',
      };
  }
}

/**
 * Fetch current placement eligibility/status for an authenticated learner.
 *
 * @param {string} ownerId Authenticated user ID for cache & fixture isolation.
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ placement: object, isFixture: boolean }>}
 */
export async function fetchPlacementState(ownerId, { signal } = {}) {
  try {
    const data = await request('/placement/status', {
      signal,
      available: false,
    });
    return { placement: placementStateSchema.parse(data), isFixture: false };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;

    if (activePlacementScenario === 'error') {
      throw new ApiError('Unable to load placement status right now.', {
        status: 500,
        code: 'SERVER_ERROR',
      });
    }

    const fixture = placementStateSchema.parse(buildPlacementFixture(ownerId || 'default-student'));
    return { placement: fixture, isFixture: true };
  }
}

/**
 * Decline optional placement and enter approved beginner lessons without unlocking
 * advanced prerequisites locally. Persists per owner so login never re-prompts.
 *
 * @param {string} ownerId
 * @param {string} [csrfToken]
 * @returns {Promise<{ placement: object, isFixture: boolean }>}
 */
export async function skipPlacement(ownerId, csrfToken) {
  try {
    const data = await request('/placement/skip', {
      method: 'POST',
      csrfToken,
      body: {},
      available: false,
    });
    return { placement: placementStateSchema.parse(data), isFixture: false };
  } catch {
    if (activePlacementScenario === 'error') {
      throw new ApiError('Could not save placement skip preference.', {
        status: 500,
        code: 'SERVER_ERROR',
      });
    }

    const skippedState = placementStateSchema.parse({
      status: 'skipped',
      hasPrompted: true,
      shouldPromptOnLogin: false,
      provisionalLevel: 'beginner',
      recommendedStart: 'Home Row Foundations (Unit 1, Lesson 1)',
      reason:
        'Placement declined. You may start approved beginner lessons right away; advanced prerequisites remain server-gated.',
      approvedBeginnerEntry: true,
      unlocksAdvancedPrerequisites: false,
      awardsRewards: false,
      awardsMastery: false,
      completesCourse: false,
      targetKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'],
      samplePassage: 'asdf jkl; fdsa ;lkj ask lad fall sad flask',
    });

    placementMemoryByOwner.set(ownerId || 'default-student', skippedState);
    return { placement: skippedState, isFixture: true };
  }
}

/**
 * Fetch course-specific entry check recommendation (reused evidence vs targeted check vs beginner entry).
 *
 * @param {string} ownerId
 * @param {string} courseId
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ entryCheck: object, isFixture: boolean }>}
 */
export async function fetchCourseEntryCheck(ownerId, courseId, { signal } = {}) {
  try {
    const data = await request(`/courses/${encodeURIComponent(courseId)}/entry-check`, {
      signal,
      available: false,
    });
    return { entryCheck: courseEntryCheckSchema.parse(data), isFixture: false };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;

    const currentPlacement = buildPlacementFixture(ownerId || 'default-student');
    let fixture;

    if (currentPlacement.status === 'skipped') {
      fixture = {
        courseId,
        status: 'skipped_beginner_only',
        reason:
          'Placement was skipped. Approved beginner entry is available; advanced units stay locked until prerequisites are completed.',
        reusedKeys: [],
        missingKeys: ['q', 'w', 'e', 'r', 't', 'y'],
        canStartBeginnerEntry: true,
        unlocksAdvancedPrerequisites: false,
        awardsRewards: false,
      };
    } else if (currentPlacement.status === 'reused_evidence' || courseId === 'c-foundations-01') {
      fixture = {
        courseId,
        status: 'reused_evidence',
        reason:
          'Your shared skill profile already provides compatible accuracy evidence for home-row keys. No repeat entry check is needed.',
        reusedKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'],
        missingKeys: [],
        canStartBeginnerEntry: true,
        unlocksAdvancedPrerequisites: false,
        awardsRewards: false,
      };
    } else if (currentPlacement.status === 'targeted_check' || courseId === 'c-speed-02') {
      fixture = {
        courseId,
        status: 'targeted_check',
        reason:
          'Some target keys in this course have sparse or stale evidence. You may take a short targeted check (no XP/mastery awarded) or begin from Lesson 1.',
        reusedKeys: ['a', 's', 'd', 'f'],
        missingKeys: ['t', 'h', 'r', 'e'],
        canStartBeginnerEntry: true,
        unlocksAdvancedPrerequisites: false,
        awardsRewards: false,
      };
    } else {
      fixture = {
        courseId,
        status: 'eligible',
        reason:
          'Optional diagnostic entry check is available before starting this course, or you can begin directly with the approved beginner lesson.',
        reusedKeys: [],
        missingKeys: ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'],
        canStartBeginnerEntry: true,
        unlocksAdvancedPrerequisites: false,
        awardsRewards: false,
      };
    }

    return {
      entryCheck: courseEntryCheckSchema.parse(fixture),
      isFixture: true,
    };
  }
}

/**
 * Fetch due spaced-repetition reviews and explicit insufficient-evidence explanations (SYS-16-23).
 *
 * @param {string} ownerId
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ queue: object, isFixture: boolean }>}
 */
export async function fetchDueReviews(ownerId, { signal } = {}) {
  try {
    const data = await request('/reviews/due', {
      signal,
      available: false,
    });
    return { queue: reviewQueueResponseSchema.parse(data), isFixture: false };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;

    if (activeReviewScenario === 'error') {
      throw new ApiError('Failed to load due reviews from server.', {
        status: 500,
        code: 'SERVER_ERROR',
      });
    }

    let fixture;
    if (activeReviewScenario === 'empty') {
      fixture = {
        dueItems: [],
        insufficientCoverageItems: [],
        totalDueCount: 0,
        recommendedPassage: '',
        reason: 'All tracked keys are currently fresh. Complete regular lessons or practice to build new evidence.',
      };
    } else if (activeReviewScenario === 'insufficient_coverage') {
      fixture = {
        dueItems: [],
        insufficientCoverageItems: [
          {
            id: 'rev-insuf-z',
            key: 'z',
            label: 'Key Z (Left Pinky Reach)',
            status: 'insufficient_coverage',
            reason: 'Only 4 attempts recorded (minimum 15 samples across 2 sessions required before mastery or review scheduling).',
            accuracy: null,
            latencyMs: null,
            sampleCount: 4,
            requiredSamples: 15,
            dueAt: null,
            priority: 'low',
          },
          {
            id: 'rev-insuf-q',
            key: 'q',
            label: 'Key Q (Top Left Reach)',
            status: 'insufficient_coverage',
            reason: 'Only 2 attempts recorded (minimum 15 samples required; cannot be treated as mastered or weak yet).',
            accuracy: null,
            latencyMs: null,
            sampleCount: 2,
            requiredSamples: 15,
            dueAt: null,
            priority: 'low',
          },
        ],
        totalDueCount: 0,
        recommendedPassage: '',
        reason: 'No keys are due for spaced review yet because several unlocked keys still have insufficient evidence coverage.',
      };
    } else {
      // 'weak_review' default: mixes weak/due items AND insufficient coverage explanations
      fixture = {
        dueItems: [
          {
            id: 'rev-weak-r',
            key: 'r',
            label: 'Key R (Left Index Reach)',
            status: 'weak',
            reason: 'Recent raw accuracy dropped to 86.5% with elevated hesitation (310 ms).',
            accuracy: 86.5,
            latencyMs: 310,
            sampleCount: 48,
            requiredSamples: 15,
            dueAt: '2026-12-08T10:00:00.000Z',
            priority: 'high',
          },
          {
            id: 'rev-due-e',
            key: 'e',
            label: 'Key E (Left Middle Reach)',
            status: 'due',
            reason: 'Scheduled retention interval elapsed (7 days since last verified practice).',
            accuracy: 94.2,
            latencyMs: 215,
            sampleCount: 64,
            requiredSamples: 15,
            dueAt: '2026-12-08T11:30:00.000Z',
            priority: 'medium',
          },
        ],
        insufficientCoverageItems: [
          {
            id: 'rev-insuf-p',
            key: 'p',
            label: 'Key P (Right Pinky Reach)',
            status: 'insufficient_coverage',
            reason: 'Only 6 attempts recorded (minimum 15 required). Excluded from weakness ranking until more evidence is collected.',
            accuracy: null,
            latencyMs: null,
            sampleCount: 6,
            requiredSamples: 15,
            dueAt: null,
            priority: 'low',
          },
        ],
        totalDueCount: 2,
        recommendedPassage: 'tree free refer deter reader ferret reef greet fever',
        reason: 'Prioritizing weak accuracy on R and scheduled retention check on E.',
      };
    }

    return {
      queue: reviewQueueResponseSchema.parse(fixture),
      isFixture: true,
    };
  }
}
