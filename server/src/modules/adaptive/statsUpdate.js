/**
 * Pure learning-statistic updates for keys and letter pairs.
 * Implements SRS Section 9.1:
 * - Accuracy statistics use insert attempts attributed to the expected key.
 * - Latency samples require two consecutive correct inserts at adjacent positions
 *   with no intervening mistake, backspace or pause.
 * - Spaces break letter-pair samples.
 * - Missing latency is unknown, not zero.
 * - EWMA smoothing with configurable alpha (default 0.2).
 * - Separate accuracy, latency, and contributing session counts.
 */

import { DEFAULT_ALPHA, DEFAULT_LATENCY_CUTOFF_MS } from './defaults.js';

/**
 * Applies exponential weighted moving average (EWMA) smoothing.
 * If previous value is null or undefined, returns the new observation directly.
 *
 * @param {number|null|undefined} oldValue Previous smoothed value.
 * @param {number} newValue New sample value.
 * @param {number} [alpha=0.2] Smoothing weight for new observation.
 * @returns {number} Updated smoothed value.
 */
export function smoothValue(oldValue, newValue, alpha = DEFAULT_ALPHA) {
  if (oldValue === null || oldValue === undefined || !Number.isFinite(oldValue)) {
    return newValue;
  }
  return oldValue * (1 - alpha) + newValue * alpha;
}

/**
 * Updates a per-key evidence record with samples from a completed learning session.
 *
 * @param {Object} currentStat Existing key statistic record.
 * @param {Object} sample Session sample data for this key.
 * @param {number} [sample.attempts=0] Accuracy insert attempts for this key.
 * @param {number} [sample.errors=0] Mistake insert attempts for this key.
 * @param {number} [sample.timed=0] Eligible latency samples for this key.
 * @param {number} [sample.totalMs=0] Sum of eligible latency durations in ms.
 * @param {Object} [rules={}] Session rules and threshold parameters.
 * @param {number} [rules.alpha=0.2] Smoothing factor.
 * @returns {Object} Updated key statistic record without altering lock status.
 */
export function updateKeyEvidence(currentStat, sample, rules = {}) {
  const alpha = rules.alpha ?? DEFAULT_ALPHA;
  const attemptsDelta = sample?.attempts ?? 0;

  if (attemptsDelta <= 0) {
    return { ...currentStat };
  }

  const errors = sample?.errors ?? 0;
  const timed = sample?.timed ?? 0;
  const totalMs = sample?.totalMs ?? 0;

  // Session accuracy percentage for this key
  const correctInserts = Math.max(0, attemptsDelta - errors);
  const sessionAccuracy = (100 * correctInserts) / attemptsDelta;
  const nextAccuracy = smoothValue(currentStat.accuracy, sessionAccuracy, alpha);

  // Latency samples: missing latency remains unknown (null), never zero
  let nextAvgMs = currentStat.avgMs ?? null;
  if (timed > 0) {
    const sessionAvgMs = totalMs / timed;
    nextAvgMs = smoothValue(currentStat.avgMs, sessionAvgMs, alpha);
  }

  return {
    ...currentStat,
    attempts: (currentStat.attempts ?? 0) + attemptsDelta,
    latencySamples: (currentStat.latencySamples ?? 0) + timed,
    sessions: (currentStat.sessions ?? 0) + 1,
    accuracy: nextAccuracy,
    avgMs: nextAvgMs,
    status: currentStat.status,
  };
}

/**
 * Updates a letter-pair evidence record with samples from a completed learning session.
 *
 * @param {Object} currentStat Existing pair statistic record.
 * @param {Object} sample Session sample data for this pair.
 * @param {number} [sample.attempts=0] Attempts on this letter pair.
 * @param {number} [sample.errors=0] Errors on the second letter of this pair.
 * @param {number} [sample.timed=0] Eligible latency samples for this pair.
 * @param {number} [sample.totalMs=0] Sum of eligible latency durations in ms.
 * @param {Object} [rules={}] Session rules and threshold parameters.
 * @param {number} [rules.alpha=0.2] Smoothing factor.
 * @returns {Object} Updated pair statistic record.
 */
export function updatePairEvidence(currentStat, sample, rules = {}) {
  const alpha = rules.alpha ?? DEFAULT_ALPHA;
  const attemptsDelta = sample?.attempts ?? 0;

  if (attemptsDelta <= 0) {
    return { ...currentStat };
  }

  const errors = sample?.errors ?? 0;
  const timed = sample?.timed ?? 0;
  const totalMs = sample?.totalMs ?? 0;

  const correctInserts = Math.max(0, attemptsDelta - errors);
  const sessionAccuracy = (100 * correctInserts) / attemptsDelta;
  const nextAccuracy = smoothValue(currentStat.accuracy, sessionAccuracy, alpha);

  let nextAvgMs = currentStat.avgMs ?? null;
  if (timed > 0) {
    const sessionAvgMs = totalMs / timed;
    nextAvgMs = smoothValue(currentStat.avgMs, sessionAvgMs, alpha);
  }

  return {
    ...currentStat,
    attempts: (currentStat.attempts ?? 0) + attemptsDelta,
    latencySamples: (currentStat.latencySamples ?? 0) + timed,
    sessions: (currentStat.sessions ?? 0) + 1,
    accuracy: nextAccuracy,
    avgMs: nextAvgMs,
  };
}

/**
 * Extracts letter-pair statistics from replayed keystroke events against assigned text.
 * Implements SRS 9.1 letter-pair rules:
 * - Adjacent consecutive positions.
 * - Spaces break letter-pair samples.
 * - Errors on a pair's second letter contribute pair-error evidence when first letter was correct.
 *
 * @param {string} text Assigned text.
 * @param {Array<Object>} events Chronologically ordered keystroke events.
 * @param {Object} [options={}] Options including latency cutoff.
 * @returns {Record<string, { attempts: number, errors: number, timed: number, totalMs: number }>}
 */
export function extractPairEvidence(text, events, options = {}) {
  const cutoffMs = options.latencyCutoffMs ?? DEFAULT_LATENCY_CUTOFF_MS;
  const pairStats = {};
  const buffer = [];
  let previous = null;
  let pausedAt = null;

  for (let index = 0; index < events.length; index++) {
    const event = events[index];

    if (event.type === 'pause') {
      pausedAt = event.t;
      previous = null;
      continue;
    }
    if (event.type === 'resume') {
      pausedAt = null;
      previous = null;
      continue;
    }
    if (pausedAt !== null) {
      continue;
    }
    if (event.type === 'backspace') {
      buffer.pop();
      previous = null;
      continue;
    }

    if (event.type !== 'insert') continue;

    const position = buffer.length;
    if (position >= text.length) break;

    const expected = text[position];
    const correct = event.char === expected;

    // Check letter pair eligibility with preceding character
    if (
      previous &&
      previous.correct &&
      previous.position + 1 === position &&
      expected !== ' ' &&
      previous.char !== ' '
    ) {
      const pair = `${previous.char}${expected}`;
      const stat = (pairStats[pair] ??= {
        attempts: 0,
        errors: 0,
        timed: 0,
        totalMs: 0,
      });

      stat.attempts++;
      if (!correct) {
        stat.errors++;
      } else {
        const delta = event.t - previous.t;
        if (delta > 0 && delta <= cutoffMs) {
          stat.totalMs += delta;
          stat.timed++;
        }
      }
    }

    previous = { correct, position, t: event.t, char: event.char };
    buffer.push(event.char);
  }

  return pairStats;
}
