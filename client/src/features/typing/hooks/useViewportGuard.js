/**
 * Hook and pure mode/viewport helpers for typing viewport, accessibility and
 * stability states (FE-30, SYS-11–14, SYS-53–55, SRS 2.2 & 8.3).
 *
 * Rules:
 *   - Minimum desktop typing viewport width is 1024 CSS pixels (SRS 2.2 / DESIGN.md 5.1).
 *   - Touch-primary devices (`pointer: coarse`) are blocked from initiating new scored
 *     sessions; no touch-typing mode is introduced.
 *   - The recorder stays mounted when an active viewport narrows so the event buffer
 *     and assigned text are never lost.
 *   - Learning modes (`practice`, `lesson`, `review`) allow pause and auto-pause when
 *     focus or viewport is lost.
 *   - Assessment modes (`placement`, `timed`, `certified`) never allow pause; timing
 *     continues during focus loss or resize (SRS 8.3).
 */
import { useState, useEffect } from 'react';

/** Minimum desktop viewport width (CSS px) for scored typing per SRS 2.2 and DESIGN.md 5.1. */
export const MIN_TYPING_WIDTH_PX = 1024;

/**
 * Pure helper classifying whether a session mode is an assessment mode where
 * pausing is forbidden and elapsed timing must continue across focus/resize changes.
 *
 * @param {string} [mode='practice'] Machine mode or display label.
 * @returns {boolean} True for placement, timed, and certified test modes.
 */
export function isAssessmentSessionMode(mode = 'practice') {
  if (typeof mode !== 'string') {
    return false;
  }
  const normalized = mode.trim().toLowerCase();
  return (
    normalized === 'placement' ||
    normalized === 'timed' ||
    normalized === 'certified' ||
    normalized.includes('placement') ||
    normalized.includes('timed') ||
    normalized.includes('certified')
  );
}

/**
 * Pure evaluation of viewport compatibility and pause rules for deterministic unit tests.
 *
 * @param {object} params
 * @param {number} params.viewportWidth Current viewport width in CSS pixels.
 * @param {boolean} [params.isTouchPrimary=false] Whether the primary pointer is coarse.
 * @param {string} [params.mode='practice'] Current session mode.
 * @returns {{
 *   isNarrow: boolean,
 *   isTouchPrimary: boolean,
 *   isAssessmentMode: boolean,
 *   pauseAllowed: boolean,
 *   canInitiateSession: boolean,
 *   showGuidance: boolean,
 *   viewportWidth: number,
 * }}
 */
export function evaluateTypingViewport({
  viewportWidth,
  isTouchPrimary = false,
  mode = 'practice',
}) {
  const isNarrow = viewportWidth < MIN_TYPING_WIDTH_PX;
  const isAssessmentMode = isAssessmentSessionMode(mode);
  const pauseAllowed = !isAssessmentMode;
  const canInitiateSession = !isTouchPrimary && !isNarrow;
  const showGuidance = isNarrow || isTouchPrimary;

  return {
    isNarrow,
    isTouchPrimary,
    isAssessmentMode,
    pauseAllowed,
    canInitiateSession,
    showGuidance,
    viewportWidth,
  };
}

/**
 * Detect whether the device's primary pointer is coarse (touch-primary).
 *
 * @returns {boolean}
 */
function detectTouchPrimary() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(pointer: coarse)').matches;
}

/**
 * React hook tracking live viewport width and pointer type without unmounting
 * or mutating the active typing recorder.
 *
 * @param {{ mode?: string }} [options]
 */
export function useViewportGuard({ mode = 'practice' } = {}) {
  const [viewportWidth, setViewportWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );
  const [isTouchPrimary] = useState(detectTouchPrimary);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    let rafId = null;

    function handleResize() {
      if (rafId !== null) {
        return;
      }
      rafId = requestAnimationFrame(() => {
        setViewportWidth(window.innerWidth);
        rafId = null;
      });
    }

    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      window.removeEventListener('resize', handleResize);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return evaluateTypingViewport({
    viewportWidth,
    isTouchPrimary,
    mode,
  });
}
