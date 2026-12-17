/**
 * Curated, team-authored English QWERTY passages for unauthenticated Guest Practice.
 *
 * Guest attempts stay local in the browser: they never write to PostgreSQL, never
 * unlock curriculum groups, and never award XP or mastery (Decision 0010, SYS-67).
 */

export const GUEST_PASSAGES = Object.freeze([
  Object.freeze({
    id: 'home-row',
    titleKey: 'guest.passageHomeRowTitle',
    descriptionKey: 'guest.passageHomeRowDescription',
    focusLabel: 'A S D F · J K L',
    text: 'asdf jkl asdf jkl fall ask dad sad lad flask salad all fall ask sad lad',
  }),
  Object.freeze({
    id: 'everyday-flow',
    titleKey: 'guest.passageEverydayTitle',
    descriptionKey: 'guest.passageEverydayDescription',
    focusLabel: 'Home + Top Row',
    text: 'steady fingers find their rhythm when you focus on clean accuracy before chasing speed',
  }),
  Object.freeze({
    id: 'full-alphabet',
    titleKey: 'guest.passageAlphabetTitle',
    descriptionKey: 'guest.passageAlphabetDescription',
    focusLabel: 'A–Z Full QWERTY',
    text: 'the quick brown fox jumps over the lazy dog while calm hands keep a smooth even pace',
  }),
]);

/**
 * Look up a curated guest practice passage by its stable ID, falling back to the
 * first passage when the requested ID is missing or unrecognized.
 *
 * @param {string} [id] Stable passage identifier.
 * @returns {Readonly<{ id: string, titleKey: string, descriptionKey: string, focusLabel: string, text: string }>}
 */
export function getGuestPassageById(id) {
  return (
    GUEST_PASSAGES.find((passage) => passage.id === id) ?? GUEST_PASSAGES[0]
  );
}

/**
 * Return the next curated guest practice passage in circular order so visitors
 * can replay with fresh text without leaving Guest Mode.
 *
 * @param {string} [currentId] Currently active passage ID.
 * @returns {Readonly<{ id: string, titleKey: string, descriptionKey: string, focusLabel: string, text: string }>}
 */
export function getNextGuestPassage(currentId) {
  const currentIndex = GUEST_PASSAGES.findIndex(
    (passage) => passage.id === currentId,
  );
  const nextIndex =
    currentIndex < 0 ? 0 : (currentIndex + 1) % GUEST_PASSAGES.length;
  return GUEST_PASSAGES[nextIndex];
}
