/** Submission view of the controller; never creates a second session owner. */
import { useSyncExternalStore } from 'react';

// Stable no-op controller for pure local sessions (e.g. Guest Practice) that never submit to the server.
const IDLE_SNAPSHOT = Object.freeze({
  status: 'idle',
  result: null,
  error: null,
  courseContext: null,
});

const NOOP_CONTROLLER = Object.freeze({
  subscribe: () => () => {},
  getSnapshot: () => IDLE_SNAPSHOT,
  submit: async () => null,
  retry: async () => null,
});

/** Expose frozen submission/retry and official state to the existing typing page. */
export function useSubmitSession(controller) {
  const activeController = controller ?? NOOP_CONTROLLER;
  const state = useSyncExternalStore(
    activeController.subscribe,
    activeController.getSnapshot,
  );
  return {
    ...state,
    submit: activeController.submit,
    retry: activeController.retry,
    isSubmitting: state.status === 'submitting',
    inputLocked: !['ready', 'typing', 'paused'].includes(state.status),
  };
}
