/**
 * Unit tests for FE-30 typing viewport, mode pause rules, and i18n parity
 * (SYS-11–14, SYS-53–55, SRS 2.2 & 8.3).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_TYPING_WIDTH_PX,
  evaluateTypingViewport,
  isAssessmentSessionMode,
} from '../../src/features/typing/hooks/useViewportGuard.js';
import en from '../../src/i18n/dictionaries/en.json' with { type: 'json' };
import ar from '../../src/i18n/dictionaries/ar.json' with { type: 'json' };

test('FE-30 enforces 1024px desktop threshold and blocks touch-primary initiation', () => {
  assert.equal(MIN_TYPING_WIDTH_PX, 1024);

  const desktop = evaluateTypingViewport({
    viewportWidth: 1024,
    isTouchPrimary: false,
    mode: 'practice',
  });
  assert.equal(desktop.isNarrow, false);
  assert.equal(desktop.canInitiateSession, true);
  assert.equal(desktop.showGuidance, false);
  assert.equal(desktop.pauseAllowed, true);

  const narrow = evaluateTypingViewport({
    viewportWidth: 1023,
    isTouchPrimary: false,
    mode: 'practice',
  });
  assert.equal(narrow.isNarrow, true);
  assert.equal(narrow.canInitiateSession, false);
  assert.equal(narrow.showGuidance, true);
  assert.equal(narrow.pauseAllowed, true);

  const phone = evaluateTypingViewport({
    viewportWidth: 390,
    isTouchPrimary: true,
    mode: 'practice',
  });
  assert.equal(phone.canInitiateSession, false);
  assert.equal(phone.showGuidance, true);

  const touchDesktop = evaluateTypingViewport({
    viewportWidth: 1280,
    isTouchPrimary: true,
    mode: 'practice',
  });
  assert.equal(touchDesktop.isNarrow, false);
  assert.equal(touchDesktop.canInitiateSession, false);
  assert.equal(touchDesktop.showGuidance, true);
});

test('FE-30 distinguishes learning pause rules from assessment no-pause modes', () => {
  for (const mode of ['practice', 'lesson', 'review', 'Adaptive Practice']) {
    assert.equal(isAssessmentSessionMode(mode), false);
    const state = evaluateTypingViewport({ viewportWidth: 1280, mode });
    assert.equal(state.isAssessmentMode, false);
    assert.equal(state.pauseAllowed, true);
  }

  for (const mode of ['placement', 'timed', 'Timed Test']) {
    assert.equal(isAssessmentSessionMode(mode), true);
    const state = evaluateTypingViewport({ viewportWidth: 1280, mode });
    assert.equal(state.isAssessmentMode, true);
    assert.equal(state.pauseAllowed, false);
  }
});

test('FE-30 English and Arabic typing dictionaries retain matching keys', () => {
  assert.deepEqual(
    Object.keys(en.typing).sort(),
    Object.keys(ar.typing).sort(),
  );
  assert.deepEqual(
    Object.keys(en.typingGuidance).sort(),
    Object.keys(ar.typingGuidance).sort(),
  );
  for (const key of [
    'mismatchSummary',
    'focusLostPractice',
    'focusLostAssessment',
    'returnToTyping',
  ]) {
    assert.equal(typeof en.typing[key], 'string');
    assert.equal(typeof ar.typing[key], 'string');
    assert.ok(en.typing[key].length > 0);
    assert.ok(ar.typing[key].length > 0);
  }
});

test('SYS-54 English and Arabic UI dictionaries have complete leaf-key parity', () => {
  const flattenKeys = (obj, prefix = '') =>
    Object.entries(obj).flatMap(([key, value]) => {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return flattenKeys(value, fullKey);
      }
      return [fullKey];
    });

  const enKeys = flattenKeys(en).sort();
  const arKeys = flattenKeys(ar).sort();
  assert.deepEqual(arKeys, enKeys);
});
