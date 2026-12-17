/**
 * Unit tests for curated Guest Practice passages (Task 11 — Practice slice, SYS-67).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GUEST_PASSAGES,
  getGuestPassageById,
  getNextGuestPassage,
} from '../../src/features/guest/guestPassages.js';

test('guest passages provide curated English QWERTY text with unique stable IDs', () => {
  assert.ok(GUEST_PASSAGES.length >= 3);
  const seenIds = new Set();

  for (const passage of GUEST_PASSAGES) {
    assert.ok(passage.id && !seenIds.has(passage.id));
    seenIds.add(passage.id);
    assert.ok(passage.text.length >= 40);
    // English lowercase letters and single spaces only — no locked/unsupported characters.
    assert.match(passage.text, /^[a-z]+( [a-z]+)+$/);
  }
});

test('getGuestPassageById falls back safely and getNextGuestPassage cycles through all presets', () => {
  assert.equal(getGuestPassageById('unknown-id').id, GUEST_PASSAGES[0].id);
  assert.equal(getGuestPassageById(undefined).id, GUEST_PASSAGES[0].id);

  let current = GUEST_PASSAGES[0];
  for (let step = 0; step < GUEST_PASSAGES.length; step += 1) {
    current = getNextGuestPassage(current.id);
  }
  assert.equal(current.id, GUEST_PASSAGES[0].id);
});
