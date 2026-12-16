/**
 * Explainable recommendations for next student activity.
 * Preserves the teammate's baseline placement/practice/timed recommendations
 * and focus-key selection, while adding stable reason codes and parameter
 * objects for explainability and localization (SYS-22).
 */

import { calculateWeakness } from '../adaptive/weakness.js';
import { selectPracticeFocus } from '../generation/fallbackGenerator.js';

/**
 * Recommends the next learning activity based on learner progress and key statistics.
 *
 * @param {Object} params Input parameters.
 * @param {boolean} params.placementDone Whether initial placement was completed or skipped.
 * @param {number} params.completedSessions Total completed learning sessions count.
 * @param {Array<Object>} params.keys Array of key statistic records.
 * @param {Array<string|Object>} [params.dueReviews=[]] Optional list of due review keys or rows.
 * @param {number} [params.targetWpm=40] Target typing speed.
 * @returns {Object} Activity recommendation with stable reason code, explanation, and focus keys.
 */
export function recommendNext({
  placementDone,
  completedSessions,
  keys = [],
  dueReviews = [],
  targetWpm = 40,
}) {
  // 1. First-time unplaced learner recommendation
  if (!placementDone && completedSessions === 0) {
    return {
      activity: 'placement',
      reason: 'Find your starting level, or skip it and start at the home row.',
      reasonCode: 'PLACEMENT_RECOMMENDED',
      reasonParams: {},
    };
  }

  const normalizedDueObjects = Array.isArray(dueReviews)
    ? dueReviews
        .map((item) =>
          typeof item === 'string'
            ? { key: item, nextReviewAt: null }
            : item,
        )
        .filter((item) => item && typeof item.key === 'string')
    : [];
  const dueKeyNames = normalizedDueObjects.map((item) => item.key);

  // 2. Overdue reviews take precedence when due (SRS 9.1)
  if (dueKeyNames.length > 0) {
    return {
      activity: 'review',
      reason: `Review due for: ${dueKeyNames.join(', ')}.`,
      reasonCode: 'REVIEW_DUE',
      reasonParams: { keys: dueKeyNames },
    };
  }

  const active = keys.filter((item) => item.status === 'in_progress');

  // 3. All unlocked keys mastered -> free practice recommendation
  if (!active.length) {
    return {
      activity: 'practice',
      reason: 'You have mastered every key. Keep your fluency sharp with practice.',
      reasonCode: 'ALL_MASTERED',
      reasonParams: {},
    };
  }

  const focusKeys = selectPracticeFocus(keys, targetWpm, normalizedDueObjects);

  // 4. Incomplete/unknown evidence keys -> explore/gather evidence
  const unknown = active.filter(
    (item) => item.accuracy === null || item.avgMs === null,
  );
  if (unknown.length) {
    const unknownKeys = unknown.map((item) => item.key);
    return {
      activity: 'practice',
      reason: `Collect more evidence for: ${unknownKeys.join(' ')}`,
      reasonCode: 'GATHER_EVIDENCE',
      reasonParams: { keys: unknownKeys },
      weakestKey: focusKeys[0] ?? unknownKeys[0],
      focusKeys,
    };
  }

  // 5. Weakest key recommendation
  // Sort by calculated weakness descending, breaking ties by accuracy asc, latency desc, then key
  const ranked = [...active].sort((a, b) => {
    const weakA = calculateWeakness(a, { targetWpm }).weakness ?? 0;
    const weakB = calculateWeakness(b, { targetWpm }).weakness ?? 0;
    if (weakB !== weakA) return weakB - weakA;

    const accA = a.accuracy ?? 100;
    const accB = b.accuracy ?? 100;
    if (accA !== accB) return accA - accB;

    const latA = a.avgMs ?? 0;
    const latB = b.avgMs ?? 0;
    if (latA !== latB) return latB - latA;

    return a.key.localeCompare(b.key);
  });

  const weakest = ranked[0];
  const roundedAccuracy = Math.round(weakest.accuracy);

  return {
    activity: 'practice',
    reason: `Your weakest key right now is "${weakest.key}" (${roundedAccuracy}% accuracy).`,
    reasonCode: 'WEAK_KEY_PRACTICE',
    reasonParams: {
      weakestKey: weakest.key,
      accuracy: roundedAccuracy,
    },
    weakestKey: weakest.key,
    focusKeys,
  };
}
