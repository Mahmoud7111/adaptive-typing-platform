/**
 * Pure typing buffer and mode-transition reducer for FE-15.
 *
 * Manages the buffer character-by-character and tracks insert/correction
 * counts without any recorder, timer or network side effects. All state
 * transitions are deterministic given the same (state, action) pair.
 *
 * The recorder (KeystrokeRecorder) owns the event stream. This reducer only
 * tracks presentation state so the TypingSessionPage can derive live metrics
 * and determine completion without duplicating recorder logic.
 */

/** @typedef {'idle'|'typing'|'paused'|'completed'} TypingPhase */

/**
 * Initial reducer state.
 *
 * @returns {{ buffer: string, totalInserts: number, correctInserts: number, phase: TypingPhase }}
 */
export function initialTypingState() {
  return {
    buffer: '',
    totalInserts: 0,
    correctInserts: 0,
    phase: 'idle',
  };
}

/**
 * Pure reducer for typing buffer transitions.
 *
 * Actions:
 *   { type: 'INSERT', char, expectedChar }  — record one printable character
 *   { type: 'BACKSPACE' }                   — remove the last buffer character
 *   { type: 'PAUSE' }                       — set phase to paused
 *   { type: 'RESUME' }                      — set phase back to typing
 *   { type: 'COMPLETE' }                    — seal the buffer as completed
 *   { type: 'RESET' }                       — return to initial state
 *
 * @param {ReturnType<typeof initialTypingState>} state Current reducer state.
 * @param {{ type: string, char?: string, expectedChar?: string }} action Dispatched action.
 * @returns {ReturnType<typeof initialTypingState>} Next state (always a new object).
 */
export function typingReducer(state, action) {
  switch (action.type) {
    case 'INSERT': {
      // Ignore input while paused, completed, or already at the end of the passage.
      if (state.phase === 'paused' || state.phase === 'completed') {
        return state;
      }

      const isCorrect = action.char === action.expectedChar;

      return {
        ...state,
        buffer: state.buffer + action.char,
        totalInserts: state.totalInserts + 1,
        correctInserts: state.correctInserts + (isCorrect ? 1 : 0),
        // Transition idle → typing on the very first character.
        phase: 'typing',
      };
    }

    case 'BACKSPACE': {
      // End-of-buffer backspace; nothing to remove while paused/completed.
      if (
        state.buffer.length === 0 ||
        state.phase === 'paused' ||
        state.phase === 'completed'
      ) {
        return state;
      }

      return {
        ...state,
        buffer: state.buffer.slice(0, -1),
        // Phase stays 'typing'; a backspace at index 0 returns to 'idle'.
        phase: state.buffer.length === 1 ? 'idle' : state.phase,
      };
    }

    case 'PAUSE': {
      // Only allow pausing while actively typing.
      if (state.phase !== 'typing') {
        return state;
      }

      return { ...state, phase: 'paused' };
    }

    case 'RESUME': {
      if (state.phase !== 'paused') {
        return state;
      }

      return { ...state, phase: 'typing' };
    }

    case 'COMPLETE': {
      // Seal the buffer; no further input is processed after this.
      return { ...state, phase: 'completed' };
    }

    case 'RESET': {
      return initialTypingState();
    }

    default:
      return state;
  }
}
