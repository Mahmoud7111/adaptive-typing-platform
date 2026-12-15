/**
 * Hook for timed test session setup and mode controls (FE-20).
 *
 * Encapsulates the policy rules that differ between practice and test modes:
 *
 *   - Timed tests: fixed durations from the SRS (1, 3, 5 minutes);
 *                  no pause permitted; focus loss continues the timer.
 *
 * The hook itself never starts a session or changes the database — that is the
 * responsibility of the session controller (sessionController.js / useTypingSession).
 * It exposes mode configuration and UI state so TestsView can render enabled/
 * disabled options and pass the correct mode to the controller.
 *
 * @returns {{
 *   timedDurations: number[],
 *   selectedDuration: number | null,
 *   selectDuration: (minutes: number) => void,
 *   canStartTimed: boolean,
 *   buildTimedSessionOptions: () => object,
 * }}
 */
import { useState } from 'react';

// SRS-approved timed-test durations (minutes). Do not add durations without an SRS update.
const TIMED_DURATIONS_MINUTES = [1, 3, 5];

/**
 * Default selection matches the most common short practice interval.
 * The user can change it before starting.
 */
const DEFAULT_DURATION_MINUTES = 1;

export function useTests() {
  const [selectedDuration, setSelectedDuration] = useState(
    DEFAULT_DURATION_MINUTES,
  );

  /**
   * Update the selected timed-test duration.
   * Silently ignores values not in the approved list to prevent UI injection.
   *
   * @param {number} minutes One of the SRS-approved durations.
   */
  function selectDuration(minutes) {
    if (TIMED_DURATIONS_MINUTES.includes(minutes)) {
      setSelectedDuration(minutes);
    }
  }

  /**
   * Whether a timed session can be started.
   * Currently blocked because the backend timed-mode contract (BE-04) is not
   * yet implemented. When BE-04 ships, remove this gate.
   */
  const canStartTimed = false;

  /**
   * Build the session-start options for the chosen timed duration.
   * The mode value sent to the server is the machine identifier 'timed', not
   * the display label. Duration is expressed in milliseconds so callers never
   * need to convert units themselves.
   *
   * Important: do not send timing policy from the client — this object is
   * passed to the controller which forwards it to the server; the server
   * enforces the actual deadline.
   *
   * @returns {{ mode: string, durationMs: number }}
   */
  function buildTimedSessionOptions() {
    return {
      mode: 'timed',
      durationMs: selectedDuration * 60 * 1000,
    };
  }

  return {
    timedDurations: TIMED_DURATIONS_MINUTES,
    selectedDuration,
    selectDuration,
    canStartTimed,
    buildTimedSessionOptions,
  };
}
