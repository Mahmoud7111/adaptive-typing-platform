# Content authoring guide

**Status: implemented foundation content bundle.** The reviewed starter files live in `server/prisma/content/`, `npm run content:validate` validates them, and seeding/session start refuse invalid content. Course authoring remains a separate pending workflow. See SRS section 9 for authoritative coverage and fallback rules and [architecture](architecture.md) for module locations.

## Word lists

Use short, appropriate English words with stable list IDs and a recorded source/licence. Remove duplicates, empty entries and accidental whitespace. Words are lowercase letters only; punctuation, uppercase and digits require a deliberately authored group or text source. A theme's words are still filtered against the session's allowed characters, and blocked words are removed before curated text is built.

Reviewed word-list shape (`server/prisma/content/wordlists/home-row.json`):

```json
{
  "id": "home-row",
  "version": "content-v1",
  "language": "en",
  "source": "team-authored",
  "license": "team-authored",
  "words": ["as", "ad", "add", "all", "ask", "sad", "dad", "fall", "flask", "salad", "lass", "fads", "lads", "adds", "alfalfa"]
}
```

The starter bundle contains the approved `home-row` and `top-row` lists. The validator rejects duplicate words, unknown theme references and curated words that also appear in the blocked list.

## Themes

Here **theme** means an exercise topic/content constraint. Light/Dark appearance is a separate interface preference in [DESIGN.md](../DESIGN.md); it must not change this configuration.

A theme supplies a label, version, source and compatible word-list references. It does not unlock keys, alter scoring or instruct a generator to ignore validation. Keep prompt instructions separate from editable theme descriptions.

```json
{
  "id": "home-row-starters",
  "version": "content-v1",
  "label": "Home row starters",
  "wordListIds": ["home-row"],
  "source": "team-authored"
}
```

Themes may be dropped when a restricted alphabet cannot support them. Tell the learner why the exercise uses drills; do not suggest a fallback error when this is intentional.

## Key groups

Define stable group IDs, unique character membership, an ordered prerequisite graph and at least one feasible drill. Spaces must be explicitly allowed by the generation spec. Uppercase, digits and punctuation need deliberately authored groups and input support.

The approved starter groups are letter-only, with punctuation introduced in separate groups:

| ID | Group | Keys | Prerequisite |
| --- | --- | --- | --- |
| 1 | Home row | `asdfjkl` | — |
| 2 | Index reach | `gh` | 1 |
| 3 | Top row | `qwertyuiop` | 2 |
| 4 | Bottom row | `zxcvbnm` | 3 |
| 5 | Home row punctuation | `;` | 1 |
| 6 | Bottom row punctuation | `,./` | 4 |

The starter source is [`keygroups.json`](../server/prisma/content/keygroups.json). Check for missing prerequisites, cycles, duplicate membership and a usable fallback for each group. Seed updates do not rewrite existing `KeyStat` evidence or already-assigned text.

## Validation and activation

1. Author or edit content using the agreed schema and record the source/licence.
2. Validate references, alphabet, blocked content and all active group prerequisites.
3. Demonstrate feasible word/drill fallback for each active group, including sparse alphabets and requested key/pair coverage.
4. Preview representative beginner and advanced exercises; review readability and suitability.
5. Review the change, assign a new content/validation version and activate it through the agreed process.
6. Invalidate incompatible cached text. Preserve already-assigned text and captured rules for active sessions.

Run `npm run content:validate` from the repository root before activating content. It validates schemas, references, prerequisite cycles, duplicate key membership, blocked words and a deterministic fallback for every starter group. Invalid content fails validation and prevents the seed/session-start paths from activating it. Admin editing must use the same validators rather than diverging formats.

All generated and fallback text passes the same applicable checks. Theme and natural prose may relax; locked characters and blocked-content rules may not. Rebuild an impossible focus specification before generation and record the reason. Do not secretly lower coverage requirements to make a validator pass.

Blocked words are normalized with Unicode compatibility decomposition, diacritics removed and case folded, then compared as whole tokens. Punctuation separates tokens and apostrophes are removed during normalization. Thus `ass` blocks the token `ASS` but does not block `class`, `pass` or `lass`; tests cover these innocent substrings. The starter blocked list is team-authored and must be reviewed when changed.

## Course authoring and reviewed starter courses (BE-12 / BE-15)

See [SRS section 9.6](srs.md#course-proposal) for approved policy. `server/prisma/content/courses/` holds the two team-reviewed starter course definitions validated by `npm run content:validate` and imported non-destructively by `server/src/modules/courses/importer.js` (`importReviewedCourses`) and `server/prisma/seed.js`:

| File | Slug & Version | Path Role | Source / Licence | Units / Lessons |
| --- | --- | --- | --- | --- |
| [`foundations-touch-typing.json`](../server/prisma/content/courses/foundations-touch-typing.json) | `foundations-touch-typing` (`v1.0.0`) | Complete beginner foundational path ending in a criteria-gated checkpoint | `team-authored` / `team-authored` | 3 units, 7 lessons |
| [`fluency-and-cadence.json`](../server/prisma/content/courses/fluency-and-cadence.json) | `fluency-and-cadence` (`v1.0.0`) | Intermediate fluency/digraph path overlapping shared QWERTY keys with separate progress | `team-authored` / `team-authored` | 2 units, 4 lessons |

Every reviewed course file must declare `slug`, `versionLabel`, `source`, `license`, `objectives`, ordered `units`/`lessons`, same-version `prerequisites`, attainable `completionCriteria`, and an explicit final `checkpoint` lesson. Validation reuses BE-12's `validateCourseDraft` (checking cycles, unreachable lessons, completion bounds, and alphabet/fallback feasibility without requiring any external LLM). Re-running `npm run db:seed` or `importReviewedCourses` adds only missing `(course, versionLabel)` snapshots and never overwrites existing authored or published versions or user accounts.

For each course, propose a title/summary, objectives, learner level, entry requirements, supported English QWERTY scope and ordered units. Each lesson references shared key groups/skills, prerequisites, permitted activity modes, difficulty/length bounds, optional theme/word lists and objective/completion rules. Reuse shared skill definitions rather than cloning keys per course. Admins define what to learn; generated exercise text can vary per learner. A themed title never permits locked characters.

Preview both novice and experienced learner paths, plus skipped placement, weak/unknown evidence, due reviews and unavailable LLM service. Validate cycles, unreachable lessons, version-owned references, safe content, attainable objectives and a feasible fallback for every activity before publication. Numeric mastery/scoring thresholds remain versioned policies from the SRS, not unchecked lesson text. Review completion/checkpoint rules and initial course outlines with the team before authoring a large catalog.

Published curriculum changes create a successor draft; retain old versions for existing progress and assignments. Course metadata and authored exercise content are not automatically translated by the LLM. Interface labels/status explanations follow existing English/Arabic UI rules.

## Interface language versus typing content

English/Arabic interface selection (SRS SYS-54) translates controls, helper copy and system explanations only. Assigned passages, authored lesson text, word lists, focus keys/pairs and QWERTY labels stay English; user/forum content stays as authored. Do not feed `uiLocale` into generation prompts, word-list selection, validation or cache compatibility. An Arabic shell presents the English exercise/input/keyboard in an explicit LTR region without rewriting stored characters or adding direction marks to the assignment. Authored content is not automatically translated. Translatable interface labels belong in reviewed UI dictionaries, not mutable exercise prose or LLM output.
