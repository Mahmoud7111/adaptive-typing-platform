/**
 * React hook that connects the KeystrokeRecorder engine to the component lifecycle (FE-15).
 *
 * Owns exactly one recorder instance per sessionId. The recorder is recreated
 * when sessionId changes (new assignment) but never on appearance, locale or
 * resize changes — those must not interrupt an in-progress event stream.
 *
 * The hook exposes stable callbacks so callers never need to worry about
 * stale closures around recorder methods.
 *
 * @param {string} sessionId   Unique identifier for the current assignment.
 * @param {{ now?: () => number }} [options]
 *   Optional injectable clock for deterministic testing (defaults to performance.now).
 * @returns {{
 *   recordInsert: (char: string) => object | null,
 *   recordBackspace: () => object | null,
 *   recordPause: () => object | null,
 *   recordResume: () => object | null,
 *   getElapsedMs: () => number,
 *   getSubmissionPayload: (sessionId: string) => object,
 *   reset: () => void,
 * }}
 */
import { useRef, useCallback, useEffect } from 'react';
import { KeystrokeRecorder } from '../engine/keystrokeRecorder.js';

export function useTypingRecorder(sessionId, options = {}) {
  // One recorder ref per mount; recreated only when sessionId changes.
  const recorderRef = useRef(null);

  // Lazily initialise, then reset whenever a new assignment arrives.
  // Using a layout effect so the recorder is ready before the first paint.
  useEffect(() => {
    if (!recorderRef.current) {
      // First mount — create a fresh recorder with the injected clock if provided.
      recorderRef.current = new KeystrokeRecorder({ now: options.now });
    } else {
      // sessionId changed — reset the existing recorder rather than replacing it
      // so any existing onEvent listeners stay in place.
      recorderRef.current.reset();
    }
  // options.now is intentionally excluded: changing the clock after mount would
  // corrupt the monotonic timeline. Only sessionId triggers a reset.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Stable callbacks that forward to the ref; they never change identity.
  const recordInsert = useCallback((char) => {
    return recorderRef.current?.recordInsert(char) ?? null;
  }, []);

  const recordBackspace = useCallback(() => {
    return recorderRef.current?.recordBackspace() ?? null;
  }, []);

  const recordPause = useCallback(() => {
    return recorderRef.current?.recordPause() ?? null;
  }, []);

  const recordResume = useCallback(() => {
    return recorderRef.current?.recordResume() ?? null;
  }, []);

  const getElapsedMs = useCallback(() => {
    return recorderRef.current?.getElapsedMs() ?? 0;
  }, []);

  /**
   * Build the strict wire payload required by the server.
   * Only events and finishTimeMs cross the API boundary.
   *
   * @param {string} sid Session ID placed in the URL — never in the body.
   * @returns {{ events: Array<object>, finishTimeMs: number }}
   */
  const getSubmissionPayload = useCallback((sid) => {
    const recorder = recorderRef.current;
    if (!recorder) {
      return { events: [], finishTimeMs: 0 };
    }
    // getSubmissionPayload on the recorder includes clientEventCount which must
    // not be sent to the server. Extract only the wire-safe fields.
    const raw = recorder.getSubmissionPayload(sid);
    return {
      events: raw.events,
      finishTimeMs: raw.finishTime,
    };
  }, []);

  const reset = useCallback(() => {
    recorderRef.current?.reset();
  }, []);

  return {
    recordInsert,
    recordBackspace,
    recordPause,
    recordResume,
    getElapsedMs,
    getSubmissionPayload,
    reset,
  };
}
