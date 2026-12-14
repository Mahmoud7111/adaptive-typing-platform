# Testing and acceptance

**Status: target acceptance plan plus dated implementation evidence; unrecorded checks remain unverified.** Use [setup](../README.md#quick-start) for verified commands when available and SRS sections 8–10 and 15 for acceptance rules.

## BE-22 analytics and cross-feature privacy/deletion verification — 13 December 2026

Implemented `server/src/modules/analytics/service.js`, mounted protected `GET /api/v1/admin/analytics`, unified cross-feature account deletion and out-of-transaction recoverable artifact cleanup in `server/src/modules/users/deletion.js` (`privacy-artifact-cleanup` durable job in `server/src/server.js`), added `AdminAuditLog` pseudonymization in `server/src/modules/admin/audit.js`, and documented the backup restoration deletion catch-up policy in [security.md](security.md#privacy-and-operations) and [development.md](development.md#be-22-analytics-privacy-cleanup-and-restore-catch-up-notes).

| Check | Evidence / result |
| --- | --- |
| Unit tests | `server/tests/unit/analytics-privacy.test.js` (4 passed): verifies known-fixture analytics aggregates, zero-denominator `null` handling, `ADMIN` role enforcement, non-log query projection, audit pseudonymization (`deleted:<16-hex>` + PII stripping), local PDF/cache artifact removal, and transient-failure deferral/drain via `JobRun.checkpoint` |
| PostgreSQL integration tests | `server/tests/integration/analytics-deletion.test.js` (3 passed): verifies `GET /api/v1/admin/analytics` role protection and zero raw-log/PII leakage; full cross-feature account deletion (session revocation, certificate 404, anonymous shared forum placeholder with peer replies intact, `GenerationAttempt` unlinking, `AdminAuditLog` pseudonymization, out-of-transaction PDF artifact removal); and `purgeKeystrokeLogs` retaining `TypingSession.payloadHash` for identical `200` retries and `409` conflicting retries |
| Static & build checks | Root `npm run lint`, `npm test`, `npm run test:integration`, `npm run build`, and `git diff --check` verified below |

## BE-23 reproducible adaptive evaluation and pilot protocol — 13 December 2026

Implemented the seeded adaptive-vs-fixed simulation harness in `server/src/scripts/simulate/` (`typists.js`, `policies.js`, `assessment.js`, `index.js`), wired the root `npm run simulate` command, added deterministic unit tests in `server/tests/unit/simulate.test.js`, and documented the multi-seed method, variability tables, trade-offs, and consented volunteer pilot protocol in [evaluation.md](evaluation.md) (SRS §15).

| Check | Evidence / result |
| --- | --- |
| Reproducible multi-seed CLI | `npm run simulate` (`be23-sim-v1`, 8 seeds `101..808`, 24 equal sessions / `2400` exact characters per policy, 40 WPM target, unseen 26-letter held-out passage) and `npm run simulate -- --profile-set=tuning` ran cleanly and produced bit-for-bit reproducible Markdown/JSON tables with `mean ± sd`, `95% CI`, and separate Foundations/Fluency course progress |
| Unit tests | `server/tests/unit/simulate.test.js` (4 passed; full `npm test` 231/231 across 32 auto-discovered unit files): verifies disjoint tuning/reporting profiles, 26-letter held-out coverage, bit-for-bit seed reproducibility, policy-neutral typist learning dynamics, exact equal session and character budgets (`adaptive.totalTypedChars === fixed.totalTypedChars`), and separate course tracking |
| Volunteer usability pilot | Protocol, privacy/pseudonymization rules, and reporting limits documented in [evaluation.md](evaluation.md#4-consented-volunteer-usability-pilot-protocol--status); live human pilot sessions remain pending team execution (zero fabricated human results) |
| Static/build checks | Root `npm run lint` (0 errors, 0 warnings), `npm run build`, and `git diff --check` passed |

## BE-19 forum and moderation services verification — 13 December 2026

Implemented authenticated forum discussion and protected Admin moderation services in `server/src/modules/forum/service.js`, `server/src/modules/forum/routes.js`, and shared Zod schemas in `packages/shared/src/forum.js`, mounted under `/api/v1/forum` and `/api/v1/admin/forum` (`SYS-39–40`, `SYS-45`).

| Check | Evidence / result |
| --- | --- |
| Unit schema & text tests | `server/tests/unit/forum.test.js` (2 passed; full `npm test` 227/227 across 31 auto-discovered unit files): verifies bounded plain-text inputs, NUL-byte stripping, rejection of spoofed moderation flags (`isPinned`, `isAccepted`), anonymous placeholder DTOs (`status: 'unavailable'`, `title: null`, `author: null`), and strict rejection of leaked private author fields (`email`) |
| PostgreSQL integration suite | `npm run test:integration` passed **32/32 tests** across all 13 auto-discovered files against `typeflow_test` (including `server/tests/integration/forum.test.js`): verifies fail-closed guest denial (`401`), CSRF enforcement (`403`), Student-only create/reply/report/accept with abuse rate limiting, wrong-owner (`403`), Admin-on-accept (`403`), and wrong-thread (`400`) rejections, concurrent accept calls obeying PostgreSQL's `ForumPost_one_accepted_per_thread` partial unique index, inert plain-text JSON handling of `<script>` XSS strings, complete exclusion of hidden threads/posts from ordinary reads/searches/counts/reports/accepts, atomic `AdminAuditLog` records for `pin`/`hide`/`delete`/`report` actions, and author account deletion preserving remaining contributors' replies under an anonymous structural placeholder |
| Static/build checks | Root `npm run lint` (0 errors, 0 warnings), `npm run build` (Prisma generate, Vite build, server entry syntax check), and `git diff --check` passed |

## BE-08 user-level spaced reviews verification — 13 December 2026

Implemented pure user-level spaced-review scheduling, due-date/overdue ordering, and outcome transitions in `server/src/modules/adaptive/spacedReview.js`, and wired them into `server/src/modules/stats/service.js`, `server/src/modules/path/service.js`, and `server/src/modules/sessions/service.js` (`SYS-21–23`, `SYS-61`, SRS 9.1 & 9.3, Decision 0012).

| Check | Evidence / result |
| --- | --- |
| Deterministic unit tests | `server/tests/unit/review.test.js` (7 passed; full `npm test` 225/225 across 30 auto-discovered unit files): verifies explicit effective-time validation, due-date boundary checks, overdue ordering with key tie-breaks, full `1/3/7/14/30` (repeating `30`) day interval progression, unrounded `>= 97%` raw accuracy and `<= 1.2x` target latency thresholds, insufficient coverage (`< 5` attempts or `< 3` latency samples) holding stage unchanged, failure resetting to `in_progress` without relocking successor groups, course-compatible alphabet filtering, and transactional `applyReviewOutcomes` behavior |
| Shared user-level course review integration | `server/src/modules/sessions/service.js` filters course-bound review (`mode: 'review'` with `{ enrollmentId, lessonId }`) to due keys inside the captured lesson alphabet without widening course keys, while updating the single shared user-level `KeyStat` schedule under the per-user `FOR UPDATE` lock and `payloadHash` retry guard |
| PostgreSQL integration suite | `npm run test:integration` passed **31/31 tests** across all 12 auto-discovered files against `typeflow_test` (including `server/tests/integration/review.test.js` and `session-modes.test.js`): verifies overdue ordering, `GET /api/v1/path` `reviewDue` flags, identical network-retry stage-advancement idempotency, insufficient evidence holding stage unchanged, failure without relocking successor groups, and shared user-level course/standalone review state |
| Static/build checks | Root `npm run lint` (0 errors, 0 warnings), `npm run build` (Prisma generate, Vite build, server syntax check), and `git diff --check` passed |

## BE-10 expanded test harness and core regression verification — 8 December 2026

Replaced hardcoded integration test lists with automatic recursive `*.test.js` discovery and explicit file-count manifests in `scripts/test-discovery.js`, wired into both `npm test` (unit) and `npm run test:integration` (`scripts/database.js`). Implemented reusable isolated session/course fixtures (`server/tests/fixtures/sessions.js`, `server/tests/fixtures/courses.js`) with failure injection and positive `typeflow_test` identity checks.

| Check | Evidence / result |
| --- | --- |
| Dynamic discovery & failing-fixture proof | `server/tests/unit/test-harness.test.js` verifies every `server/tests/unit/*.test.js`, `client/tests/unit/*.test.js`, and `server/tests/integration/*.test.js` file is discovered and printed with counts; proves an intentional failing new-test fixture fails execution with a non-zero exit code; proves empty discovery throws |
| Database target guard | Verified refusal of `typeflow_dev`, remote hosts, non-PostgreSQL protocols, and missing URLs before database access (`scripts/database-target.js`) |
| Shared fixtures & failure injection | `server/tests/fixtures/sessions.js` (`buildTypingSubmission`, `buildCorrectedPausedSubmission`, `createFailureInjectingClient`, `withIsolatedDatabaseFixture`) and `server/tests/fixtures/courses.js` (`buildFoundationalCourseUnits`, `LEARNER_SKILL_PROFILES`, `createIsolatedCourseFixture`) |
| Core regression integration suite | `server/tests/integration/regression-harness.test.js` covers mid-transaction atomic rollback + clean retry, identical vs conflicting retry (`409`), cross-user ownership denial (`404`), CSRF rejection (`403`), and concurrent two-session XP aggregation; live PostgreSQL run pending Docker Desktop Linux engine startup (`//./pipe/docker_engine` unavailable in this session) |
| Static/unit/build checks | Root `npm run lint`, `npm test` (auto-discovered unit suite), and `npm run build` passed |

## FE-26 DESIGN.md visual and interaction parity verification — 10 December 2026

Audited the single CSS entry point (`client/src/index.css`), all 10 anchor compositions, 3px semantic focus rings, forced-colour and reduced-motion modes, RTL/LTR isolation, 44px minimum control hit targets, and responsive reflow against [DESIGN.md](../DESIGN.md) sections 1–12 (`SYS-53–56`).

| Check | Evidence / result |
| --- | --- |
| Token, layout & hygiene unit tests | `client/tests/unit/design-parity.test.js` (5 passed; full `npm test` 134/134 passed): confirms 34/34 semantic colour variables (including dark `--tf-color-focus-ring: #9CB9FF` and `--color-action-focus`), 11/11 product colour pairs in Light, Dark and `@theme inline`, single stylesheet entry (`client/src/index.css`), approved Google Font families (`Open Sans`, `Source Serif 4`, `IBM Plex Mono`, `Noto Sans Arabic`), layout/radius/motion/focus/forced-colour rules, section 9.3 landing frame order without invented social proof, and zero hardcoded legacy focus shadows, raw `purple-*` classes, or media-only `dark:*` variants across `client/src/**/*.jsx` |
| Visual, WCAG & RTL parity fixes applied | `client/src/index.css`: dark `--tf-color-focus-ring: #9CB9FF`, 11 product colour pairs, unlayered 3px `:focus-visible` outline (`2px` offset, `0s` transition) overriding bare `focus:outline-none`, and `@media (forced-colors: active)` `Highlight` focus rings. Component fixes: removed hardcoded `rgba(6, 102, 223, 0.2)` focus shadows in `AuthPages.jsx` and `ProfileView.jsx`; adopted `bg-streak-panel`, `text-ink`/`text-muted` in `Dashboard.jsx` and `OfficialResult.jsx`; adopted `text-chart-speed`, `text-chart-accuracy`, `bg-selected-key-evidence`, and keyboard-focusable scrollable table regions (`tabIndex={0}`, `role="region"`) in `ProgressView.jsx`; adopted `bg-keyboard-case` and solid cobalt target keycaps in `KeyboardGuide.jsx`; raised compact action targets to `>= 44px` (`min-h-11`) in `LearningPath.jsx`, `CoursePathPage.jsx`, `LessonNode.jsx`, `CourseEntryCheck.jsx`, and `AnalyticsPanel.jsx`; replaced broken `dark:*`/`purple-*` and low-contrast `bg-error-text text-white` / `opacity-75` / `bg-action-primary/10` / `bg-action-primary/90` styles and `animate-pulse`/scale shifts in `CoursePathPage.jsx`, `LessonNode.jsx`, `CourseEntryCheck.jsx`, and `PlacementPage.jsx`; switched physical `text-left`/`text-right` to logical `text-start`/`text-end` in `AnalyticsPanel.jsx` and `TypingSessionPage.jsx` |
| 10-anchor browser & stress-state matrix | `client/tests/e2e/design-parity.spec.js` (7 passed in Chrome) plus regression checks across existing E2E specs: `01 Landing` (`1440..320px` + Dark/Arabic/reduced-motion/200% zoom stress); `02 Log in` & `03 Register` (`1440×1024` split modal + `320px` Dark/Arabic credential & mismatch error stress); `04 Dashboard` & `10 Mobile dashboard` (`1440×1024`, `1024×768`, `390×844` + `320px` Dark/Arabic 200% zoom & empty-history stress); `05 Course learning path` (`/learning-path` & `/courses/c-foundations-01/path` at `1440×1024` + `320px` Dark/Arabic unmet-prerequisite warning stress); `06 Active typing` (`1440×1024` & `1024×768` with Large text + Reduced pressure + `<1024px` phone device-guidance stress); `07 Official result` (`1440×1024` + `null` unavailable-metric & `320px` 200% zoom stress); `08 Progress` (`1440×1024` separated trends/heat map + `320px` Dark/Arabic locked-key null-latency stress); `09 Admin overview` (`1440×1024` + `320px` Dark/Arabic 200% zoom & null AI-pass-rate stress); plus `forcedColors: 'active'` skip-link, 3px focus-ring geometry, and dialog `Escape` focus-return verification |
| Static/build checks | Root `npm run lint` (0 errors, 0 warnings) and `npm run build` passed (existing >500 kB Vite chunk-size warning remains) |

**Reviewed visual and scope boundaries linked to `DESIGN.md` frames/requirements:**

| Frame / requirement | Reviewed boundary / open tracking |
| --- | --- |
| `01 Landing` & public header (`DESIGN.md` §9.3, `SYS-53`) | Omits the optional public Courses mega-menu and unauthenticated guest typing route until public course endpoints (`BE-11–12`) and the [guest practice integration boundary](api-contract.md#guest-practice-integration-boundary) are approved; CTAs route cleanly to `/register` and `/login` without simulated guest scores or efficacy claims |
| `04 Dashboard` recommendation surface (`DESIGN.md` §9.1, `SYS-53`) | Preserves `bg-surface` (`#FBFAF8` Light / `#242E3E` Dark) rather than an inverse navy card fill to maintain the established FE-06/FE-10 `dashboard-session.spec.js` browser acceptance contract while adopting `bg-streak-panel`, semantic ink/muted typography, and the 3px focus ring |
| `05 Course learning path` layout (`DESIGN.md` §6.1 & §9.1, `SYS-58–61`) | Renders ordered units and lessons as structured accessible cards with `shadow-node` on the recommended next lesson, discrete status badges, and `>= 44px` controls rather than a free-form winding SVG canvas, preserving DOM/keyboard order and 320px/200% zoom reflow while backend course persistence (`BE-11–15`) remains fixture-backed |
| Cross-browser & screen-reader sign-off (`DESIGN.md` §§10, 12, `SYS-53–55`) | Automated Chrome `axe-core` WCAG 2.2 AA, `forcedColors: 'active'`, `prefers-reduced-motion: reduce`, 200% zoom, and 320px reflow pass; manual NVDA/VoiceOver screen-reader walkthroughs and Firefox/Edge checks remain open release gates alongside FE-33 |

## FE-30 typing viewport, accessibility and stability verification — 10 December 2026

Completed typing viewport guard (`MIN_TYPING_WIDTH_PX = 1024`), mode-aware pause/timing preservation, persistent non-colour mismatch summary, and keyboard-accessible focus return (`SYS-11–14`, `SYS-53–55`, SRS 2.2 & 8.3).

| Check | Evidence / result |
| --- | --- |
| Unit tests | `client/tests/unit/typing-viewport.test.js` (3 passed; full `npm test` 129/129 passed): verifies 1024px desktop threshold, touch-primary initiation blocking, learning vs assessment (`placement`, `timed`, `certified`) no-pause rules, and English/Arabic dictionary key parity |
| Browser checks | `client/tests/e2e/typing.spec.js`: exercises non-colour mismatch summary, Backspace correction, Reduced pressure, Large text, Dark theme, Arabic RTL shell with preserved English/LTR passage and QWERTY keyboard guide, keyboard focus-return control, and mid-session resize below 1024px with preserved buffer and automatic practice pause/resume |
| Static/build checks | Root `npm run lint` (0 errors, 0 warnings) and `npm run build` passed (existing >500 kB Vite chunk-size warning remains) |

## FE-33 supporting/admin acceptance — 27 November 2026

FE-33 is an acceptance and verification task. It confirms supporting flows against their live or explicitly labelled fixture boundaries and records unfinished backend routes separately.

| Check | Evidence / result |
| --- | --- |
| Local unit/static checks | `npm test` passed 112 tests; `npm run lint` and `npm run build` passed (existing >500 kB bundle-size warning remains) |
| Supporting certificate browser checks | `client/tests/e2e/certificates.spec.js` passed 3 Chrome checks: valid public record, revoked/not-found and unavailable error states, owned-list unavailable state, and Arabic Dark 320px reflow |
| Integrated Admin browser checks | `client/tests/e2e/admin.spec.js` passed 3 Chrome checks: Student denial, Admin user/content/settings/moderation reachability on 320px, and Arabic Dark accessibility/private-log checks |
| Forum acceptance | Existing `client/tests/e2e/forum.spec.js` remains comprehensive for report, accepted-answer, authored-text, hidden/deleted and retry flows. It is excluded from CI on Linux headless Chrome because the documented run hangs/timeouts under that environment |
| Real versus fixture boundaries | Public certificate verification uses the existing real `/certificates/verify/:code` transport; owned certificate listing/PDF remains unavailable. Forum/Admin management/settings/content remain explicitly labelled fixtures; no fixture action claims persistence |
| Remote CI | GitHub Actions run [46065597218](https://github.com/shahd-w21/adaptive-typing-platform/actions/runs/46065597218) succeeded for merge commit `ccd6e8f9e7935800832f519065cff9041f3ca0f7` (`CI` run 127). The workflow checks lint, unit, integration, build and selected browser specs |
| Fresh clone | Isolated clone verified commit `ccd6e8f9e7935800832f519065cff9041f3ca0f7`. `npm ci`, `npm run setup:env`, Prisma generation, lint and build passed; unit tests passed 112/112 after Prisma generation. Node is 24.13.1 locally rather than pinned 24.14.0; database startup was blocked by the local 5432 port conflict, so database integration was not rerun |

**Unfinished backend routes visible after FE-33 review:**

| Area | Status |
| --- | --- |
| Owned certificate list/download/PDF | Route and owner DTO not implemented; the owned screen states `Certificate list not available yet` |
| Forum | Development fixture only; public reading, exact routes, persistence, moderation and audit policy remain to agree |
| Admin moderation | UI queue placeholder only; pin/hide/delete, report and audit persistence remain unimplemented |
| Admin certificate revocation | UI placeholder only; revoke route/audit/public-status implications remain unimplemented |
| Admin audit | Minimal audit view remains unimplemented; no raw keystrokes, tokens or private logs are displayed |
| Full cross-browser/human acceptance | Firefox/Edge, manual screen readers, forced-colour and live-cookie/CORS journeys remain open |

## FE-23 admin content and settings verification — 27 November 2026

FE-23 adds the development content-management and versioned learning-settings UI for SYS-42–43 and SYS-45.

| Check | Evidence / result |
| --- | --- |
| Unit tests | `client/tests/unit/admin-content-settings.test.js` passed 6 checks: English key-compatible validation, duplicate/prerequisite/blocked-content errors, activation versions, settings bounds, stale-version conflict and production fail-closed boundaries |
| Browser checks | `client/tests/e2e/admin-content-settings.spec.js` passed 3 Chrome checks: validation preview/confirmation activation, feasibility and stale-version errors, and Arabic Dark 320px axe WCAG 2.1 AA reflow |
| Static/build checks | Root lint and production build passed; the existing >500 kB bundle-size warning remains |
| Boundary | Word lists, themes, key groups and settings are development fixtures only. Production fails closed. Running assignments keep captured text/settings; activation UI does not claim retroactive changes |

## FE-18 admin user-management verification — 27 November 2026

FE-18 adds the protected Admin user-directory UI for search, pagination, account deactivation/deletion, admin creation, confirmation and last-active-admin protection.

| Check | Evidence / result |
| --- | --- |
| Unit tests | `client/tests/unit/admin-users.test.js` passed all 5 checks: safe DTO shape, search/pagination, last-admin denial, failed-write retry, CSRF requirement and unavailable production boundary |
| Browser checks | `client/tests/e2e/admin-users.spec.js` passed all 3 Chrome checks: search/create flow, retained record with confirmation retry, and Arabic Dark 320px reflow with axe WCAG 2.1 AA checks |
| Static/build checks | Root lint and production build passed; the existing >500 kB bundle-size warning remains |
| Boundary | Development uses an explicitly labelled in-memory fixture; production fails closed with `FEATURE_UNAVAILABLE`. Admin access remains server-authorized and the real admin user routes/audit contract remain pending |

## FE-31 acceptance verification — 26 November 2026

Verified dashboard/progress/reward/analytics frontend flows against current migrated API contracts and labelled future fixtures.

| Check | Evidence / result |
| --- | --- |
| Contract & unit tests | `server/tests/unit/progress-contracts.test.js` (6 passed), `gamification-contracts.test.js` (5 passed), `admin-analytics-contracts.test.js` (21 passed): schema validation, zero-denominator `null` rules, owner-scoped query keys, reward deduplication, and English/Arabic key parity |
| Browser acceptance specs | 11 passed in Playwright (`progress.spec.js`: 4, `rewards.spec.js`: 2, `analytics.spec.js`: 2, `achievements.spec.js`: 3) plus `admin-analytics.spec.js`: 3 passed |
| Current vs future separation | `/progress` and `/gamification` consume real migrated DTOs without fixture notices; `GET /admin/analytics` (`404`, BE-22 pending) falls back to a validated payload explicitly labelled `Development fixture` |
| Mode, denominator & filter checks | Learning vs assessment modes remain separated; locked keys/zero denominators display `Not available` rather than `0 ms` / `0.0 %` / `100.0 %`; accessible data tables and `axe-core` WCAG 2.1 AA checks pass; theme and language changes preserve active filters |
| Rewards & active typing | Recovered/retried submissions do not double-celebrate; logout/account switch clears `RewardsContext` notifications; zero polling or background API requests occur during active typing (`refetchOnWindowFocus: false`, no `refetchInterval`) |
| Static/build checks | Root `npm run lint` and `npm run build` passed (existing client >500 kB chunk-size warning remains) |

## FE-06 / FE-10 verification — 22 October 2026

Implemented the existing dashboard and owned-practice boundaries; this is not acceptance of future courses or every typing mode.

| Check | Evidence / result |
| --- | --- |
| Unit tests | 43 passed, including 11 new dashboard/controller checks: DTO validation, nullable/zero values, double start, frozen retries, dropped-response recovery, reload, failed abandonment and late account/logout responses |
| Real API integration | 7 passed against guarded `typeflow_test`; the new test uses real cookie authentication, server assignment/scoring, deliberately drops a committed response, recovers without resubmitting, and verifies dashboard history/XP/streak |
| Browser checks | 36 passed in Chrome 155.0.8059.85: 12 new dashboard/session checks plus the 24 existing shared UI checks |
| Dashboard states | New/returning accounts, loading, no history, permission denial, server error/retry, isolated path failure and stale-data warning after refresh failure |
| Presentation | English/Arabic and Light/Dark dashboard reflow/accessibility; existing System resolver checks; real-assignment fixture survives theme/locale/large-text/viewport changes with its recorded input intact |
| Browser data source | Explicit intercepted HTTP fixtures; no developer database writes. The real scoring/authentication loop is the separate PostgreSQL integration test, not a mocked browser claim |
| Static/build checks | Root lint and production build passed; the existing JavaScript bundle-size warning remains |

Defects found and resolved: keyboard-inaccessible horizontal history table; malformed path-error prop; premature redirect before reload recovery; lost pointer after failed recovery; external font timeouts; cold-run assertion timeouts. Browser tests isolate external fonts and exercise fallback fonts; production font delivery is unchanged. The final run uses condition-based waits, a 60-second test limit and 15-second assertion limit. No fixed sleeps were added.

**Handoff / still pending:** Dev 4 dashboard review, Dev 1 lifecycle review, human Arabic wording approval, live browser cookie/CORS and screen-reader acceptance, and visual review with delivered web fonts. Course resume linkage, frontend wiring for non-practice modes, translated reason codes and FE-16 reward notifications remain future work. The backend has no idempotent start contract; a lost start response may leave an orphan assignment, which is explained without an automatic retry. Unfinished typing events are intentionally not persisted across reload.

## Test layers

Use `.test.js` for JavaScript tests and `.jsx` where a React test renders JSX. Cover `client/`, `server/` and the shared package as appropriate. Baseline checks are JavaScript linting, runtime validation, tests and build; static-type checking is not required.

| Layer | Highest-value checks |
| --- | --- |
| Pure unit tests | Replay, scoring denominators, timing, accuracy gate, missing evidence, mastery/review, feasible fallback |
| Database integration | Ownership, atomic rollback, duplicate submission, concurrent updates, unique rewards, revocation, deletion |
| Browser flow | Register/verify → type → official result; focus/pause, restart, deadline, accessibility and network retry |
| Presentation/localisation | Light/Dark/System, English/Arabic RTL/LTR, desktop/mobile non-typing layouts, owner/guest preferences, unchanged English typing state |
| Content validation | Word/group/theme references, allowed alphabet, coverage feasibility, blocked text and cache versions |
| Performance | SRS workload and reference environment; warm/cold results separately |

<a id="be-05-content-schemas-and-dependable-fallback"></a>
## BE-05 content schemas and dependable fallback — 30 November 2026

| Check | Evidence / result |
| --- | --- |
| Unit tests | Root `npm test` passed all 128 tests, including 13 focused content-pipeline cases for tiny alphabets, impossible focus, pair-length separators, repeated whitespace, whole-token blocking, curated/drill fallback and invalid bundles |
| Content activation | `npm run content:validate` passed for six starter groups; each received a deterministic usable curated-word or constrained-drill fallback |
| Session integration | `npm run test:integration` passed all 10 PostgreSQL tests, including validated session metadata, unchanged assignment DTOs, invalid-content failure before session creation and preserved punctuation `KeyStat` evidence |
| Static/build | `npm run lint`, `npm run build` and `git diff --check` passed. The build reports the existing >500 kB client chunk warning and a `keyStatSchema` shared-export namespace conflict; neither failed the build |
| Remaining evidence | Remote CI and human curriculum review beyond the user's approval are not established by these local checks. LLM/cache generation remains outside this task |

## FE-34 typing correctness, retry and input performance — 26 November 2026

**Status: focused implementation checks passed; the local input-to-DOM target was not met.** The current shared/API contract implements practice only. Placement, lesson, review, timed and certified session modes remain rejected at both the client validation boundary and server endpoint; their sample screens are not acceptance evidence for server modes.

| Check | Evidence / result |
| --- | --- |
| Recorder/shared unit tests | Root `npm test` passed 56 tests, including deterministic monotonic event ordering, pause/resume, reset, strict submission projection and no-fetch rejection for unsupported modes |
| Practice browser flow | `client/tests/e2e/typing.spec.js` covers wrong/correct characters, Backspace, Shift-produced printable characters, paste/drop blocking, focus, hand-guide toggling, practice pause, resize and official-result/history presentation |
| Retry browser flow | `client/tests/e2e/session-retry.spec.js` covers committed lost response recovery without a second submit, identical retry after a pre-commit drop, conflict handling and expiry before retry |
| Real API | `npm run test:integration` passed all 7 PostgreSQL integration tests. The owned-practice test now verifies unsupported modes return `400`, identical retries return the saved result, conflicting payloads return `409`, and saved sessions appear in the owned history DTO |
| Browser tests | The targeted landing, typing and retry checks passed 9/9; the opt-in five-minute input measurement also passed. A full-suite attempt showed multiple failures in forum specs and was stopped, so no full-suite pass is claimed |
| Static/build | Root lint and production build passed; the existing Vite chunk-size warning remains |

**Five-minute input measurement:** run from the repository root in PowerShell with `$env:TYPEFLOW_RUN_TYPING_PERF='1'; npm run test:ui --workspace=client -- tests/e2e/typing.spec.js --grep "five-minute scripted practice"`. On this Windows host, the latest five-minute scripted run lasted 300.21 s and recorded 1,490 accepted keydowns and 1,490 corresponding passage DOM updates (no dropped accepted events observed). The measured p95 was **95.2 ms** and maximum **170.7 ms**, above the SRS target of 16.7 ms; the test reports this result rather than asserting target success.

Measurement method and limits: Playwright sent `a` key presses at a 200 ms target interval against a 3,000-character intercepted practice assignment in headless Chrome at 1280×900, device-pixel ratio 1. A page-side keydown listener timestamped accepted inputs; a `MutationObserver` timestamped the corresponding successful-character class mutation. This measures input-to-DOM-update, not paint completion, scan-out or physical display latency; the headless run has no meaningful physical display refresh-rate measurement. All API traffic in this browser measurement was intercepted, with Vite served on loopback.

Environment: Windows, Intel Core i7-13650HX (14 cores / 20 logical processors), 15.7 GB RAM, NVIDIA GeForce RTX 3050 Laptop GPU, Node 24.12.0, npm 11.6.2, headless Chrome 158.0.0.0, Playwright 1.64.1. The browser reported 20 logical processors and device-pixel ratio 1. Node 24.12.0 is below the repository's declared minimum 24.14.0; treat this result as local diagnostic evidence, not release acceptance. It is not representative of the required 200-user backend load profile.

## BE-03 authoritative replay — 25 November 2026

Server replay validates event shape/order and mode pause rules, preserves raw/final metric denominators, derives separate expected-key and eligible letter-pair evidence, applies timed deadlines/full-duration scoring, and reports certified `focusLost` events without treating them as misconduct proof. Unit fixtures cover fixed SRS formulas, corrections, wrong input, pair errors/latency eligibility, invalid streams, early text exhaustion, deadlines, and focus-loss boundaries. The owned-practice integration test confirms a malformed sequence leaves the session created with no saved result/log or XP effect.

Verification: all 63 unit tests and lint passed; all 10 guarded PostgreSQL integration tests passed. BE-04 now exposes the shared mode lifecycle under the defaults in decision 0012; this BE-03 evidence predates those route changes.

## BE-04 current lifecycle baseline — 25 November 2026

`npm run test:integration` registers `server/tests/integration/session-modes.test.js` through the guarded `typeflow_test` runner. Authenticated starts check placement, standalone lesson, due-review rejection and success, 1-minute timed, and certified assignments with captured policy fields. The test also submits a due review and verifies its next schedule, and exercises persisted placement/lesson/timed/certified results for mode-specific learning/reward eligibility and full timed duration. Certified retains the focus-loss event; placement changes neither mastery nor rewards. Assessment history does not suppress placement recommendation. Bounded history/detail preserve each mode. Practice checks target/timezone re-read under lock, captured settings/engine/expiry, abandon-and-restart, expired rejection without a result/log, concurrent identical submission and a submit-versus-abandon race with one terminal outcome. Adapter-level PostgreSQL serialization errors are retried. `features.test.js` covers ownership, same-payload recovery, conflicts, concurrent sessions and saved results.

Verification after the BE-04 and adaptation changes: all 67 unit tests passed when run directly by file, root lint passed, Prisma Client generation and the client production build passed, and all 10 guarded PostgreSQL integration tests passed. The integration wrapper applied the additive review-schedule migration to `typeflow_test`; it covered authenticated mode starts, placement evidence/group skips, due-review success/failure/insufficient coverage, all timed durations, a certified threshold pass, mode-specific effects, retries/conflicts, expiry and terminal races. Focus tests verify that generated practice covers every eligible key, repeats selected focus keys, excludes locked keys, and moves the recommendation when a user's weakest-key evidence improves. `npm test` itself cannot launch Node's parallel workers in this Windows sandbox (`spawn EPERM`); the same test files were therefore run directly and all passed. The existing client bundle-size warning remains. Human Dev 2 review is still separate from implementation evidence. Course-linked lesson context and certificate issuance/PDF/list behavior are outside this lifecycle; decision 0012 records the operational defaults used here. No non-practice client UI wiring or browser acceptance is claimed.

**Repeat verification — 26 November 2026:** all 67 unit tests again passed when run one file at a time. The standard `npm test` command still fails only because Node cannot spawn its parallel workers in this Windows sandbox (`spawn EPERM`). All 10 guarded PostgreSQL integration tests passed; that run applied the new course catalog/enrollment migration to `typeflow_test` and exercised the BE-04 lifecycle cases. BE-01's agreed auth/practice contract phase is recorded complete; review of the separately added course API contract remains pending. BE-04 implementation checks pass, with Dev 2 reviewer sign-off still pending. This run did not repeat BE-02's separate fresh-database, populated-upgrade, or restored-fixture checks from 25 November, and it did not test course APIs or browser screens.

## Fixed scoring examples

Use server-reconstructed counts. These examples illustrate SRS formulas; do not replace them with a library's different WPM convention.

| Case | Inputs | Expected result |
| --- | --- | --- |
| Perfect timed minute | `I=C=B=F=100`, `M=1` | Gross/net 20 WPM; both accuracies 100% |
| Corrected mistakes | `I=110`, `C=100`, `B=F=100`, `M=1` | Gross/net 20; raw about 90.91%; final 100% |
| Five remaining errors | `I=B=100`, `C=F=95`, `M=1` | Gross 20; net 15; both accuracies 95% |
| Unattempted timed suffix | 500 assigned characters; `I=C=B=F=100`, `M=1` | Same as perfect minute; suffix is not an error |
| No printable attempts | `I=B=0` | Accuracy unavailable; no reward/certificate |

Add event-level fixtures for backspace at position zero, incorrect inserts, Shift, held-key repeats, equal timestamps, invalid sequence numbers, pauses, post-deadline events and text exhaustion. Check unrounded threshold comparisons and differences between learning and test modes.

## Acceptance evidence register

For each implemented requirement, add a row or link to a tracked test. Do not mark an entire SYS range passed from one happy-path test.

| SYS ID | Scenario | Test/manual procedure | Result/date | Evidence/owner |
| --- | --- | --- | --- | --- |
| SYS-46 | Lost response, identical retry | TBD | Not run | TBD |
| SYS-47 | Two sessions update the same student | TBD | Not run | TBD |
| SYS-48 | Reset/deactivation invalidates old session | TBD | Not run | TBD |
| SYS-53 | Light/Dark/System applies consistently without session reset | Presentation matrix below | Not run | TBD |
| SYS-54 | English/Arabic UI, English/LTR exercises and stable scoring | Localisation checks below | Not run | TBD |
| SYS-55 | Desktop/mobile feature parity outside typing; device guidance | Responsive checks below | Not run | TBD |
| SYS-56 | Preference defaults, ownership, partial merge and failure recovery | Persistence checks below | Not run | TBD |

Expand to cover all requirements before release. Use a dedicated test database with a positive identity check before any reset. Never run destructive test setup against shared development or production data.

## FE-03 shared interface browser checks

Run `npm run test:ui --workspace=client` from the repository root after the root workspace install. The restored suite uses installed Google Chrome through Playwright and starts/stops an isolated Vite server on `127.0.0.1:5174`; port 5174 must be free. No Docker services or login credentials are needed. All `/api/v1/` requests are intercepted with synthetic responses, and `tests/fixtures/shared-ui.html` is a test entry only, outside the production build. Runs normally generate ignored artifacts under `client/test-results/`; the previously deleted results have not been restored.

The restored [browser suite](../client/tests/e2e/shared-ui.spec.js) covers:

- Public, Student and Admin headers/drawers in English/Arabic and Light/Dark at 320px and 1280px; axe checks of headers, sidebars and open drawers, focus containment/return and page-width assertions with overflow masking removed.
- Keyboard skip links, public destinations/authentication, Admin/profile navigation, preference menu arrows/Home/End/Escape, and the same authorized Admin destinations/actions on phones.
- Loading, empty, safe generic/permission errors, explicit retry, Cancel-first confirmation focus, pending dismissal prevention, failed confirmation retry and successful focus return in both locales/themes.
- Mobile typing entry issuing zero assignment requests; an existing sample review retaining entered correct/incorrect characters and English/LTR passage after theme, locale and viewport changes, including confirmation dismissal.
- Existing profile/forum modal labels and focus behavior; supporting-page reflow; wrong-role denial; all Admin section controls and a contained, keyboard-focusable user table at 320px with 200% root text size.

**Local verification, 22 October 2026:** `npm run lint` passed; `npm test` passed all 31 tests; `npm run build` passed Prisma generation, the client production build and server entry syntax; `npm run test:ui --workspace=client` passed all 24 browser tests using Windows Google Chrome 155.0.8059.86, Playwright 1.64.1 and axe-core 4.14.0. Representative Light/Dark and Arabic drawer screenshots were visually inspected. New documentation links, translation encoding and `git diff --check` passed. Database integration tests and remote CI were not rerun for this frontend task.

This is focused shared-interface evidence, not acceptance of the entire SYS-11/53–55 range. Owner Dev 5 and reviewer Dev 1 still need to demonstrate the flows together and review the new Arabic copy. Manual screen-reader/forced-colour checks, Firefox/Edge, real-API browser journeys, complete feature-page localisation and broader release acceptance remain pending. Admin/forum/certificate screen bodies and workflows belong to their follow-on feature tasks; their fixture notices remain visible. Official scoring, reward saving and database behavior are outside FE-03.

Defects found and corrected during FE-03: missing phone public navigation, drawer/dialog keyboard boundaries and focus return, disappearing menu-option focus, unsafe narrow popup placement, nested loading/permission main landmarks, assignment creation before phone guidance, overflowing certificate actions, and uncontained Admin navigation/table layout. Test-selector mistakes and Arabic encoding damage introduced during implementation were corrected before the final run. The production bundle still emits the existing over-500-kB chunk warning; local Node 24.13.1 is below the repository's pinned 24.14.0 and emitted an engine warning during test-tool installation.

## FE-08 forum browser checks

Run `npm run build` before `npm run test:ui --workspace=client`. The browser config now includes [forum checks](../client/tests/e2e/forum.spec.js) alongside the preserved FE-03 suite. Tests use the isolated Vite origin on port 5174, a test-only [forum entry](../client/tests/fixtures/forum.html), disposable adapters and intercepted authentication/preferences. One test starts the built production app on port 5175 to verify that the forum fails closed without a real API; both ports must be free. No real forum endpoint or developer database is used.

Coverage includes list loading/error/retry and empty state; list/reply pagination; empty threads; create and reply drafts retained across failed/lost responses and deduplicated retries; literal HTML/script-like text and mixed authored languages; owner-only single accepted-answer replacement and retry; reporting without browser hiding; explicit read-only DTOs; unavailable/hidden detail and hidden/deleted replies; English/Arabic, Light/Dark, 320px/1280px, axe checks, keyboard entry/dialog focus, and 200% text reflow. The existing FE-03 test still checks active English/LTR typing state across appearance, locale and viewport changes.

**Local verification, 22 October 2026:** root `npm run lint` passed; `npm test` passed all 32 unit tests; `npm run build` passed Prisma client generation, the client production build and server syntax; `npm run test:ui --workspace=client` passed all 42 browser tests (18 forum and 24 preserved shared-interface checks) using Windows Chrome 155.0.8059.86. English mobile and Arabic Dark desktop screenshots were visually inspected. All 48 forum translation leaf keys and interpolation parameters match across English/Arabic; new local links/anchors and `git diff --check` pass. Fixture implementations/test markers are absent from the production bundle. Prisma generation does not alter the schema or migrate/reset data.

Defects corrected during FE-08 include lost keyboard focus after an accepted-answer/report control disappears, retained generic fixture notices on an unavailable production forum, ambiguous browser-test selectors, an incomplete authentication test DTO and an incorrect test expectation about the existing anonymous redirect (`/register`). The final run has no failing checks. The existing production bundle-size warning above 500 kB remains.

**Search/filter follow-up, 22 October 2026:** root lint, client production build and all 45 browser tests pass (21 forum and 24 shared-interface checks). Added checks cover combined search/category/accepted-answer criteria before pagination, page reset, Clear filters, no-match recovery, off-page matches, exclusion of hidden/deleted text from filtered matches/counts, failed search retry, rapid query replacement, and Arabic criteria retained across detail navigation and appearance/locale changes. The complete English/Arabic Light/Dark viewport/accessibility matrix still passes, including 200% text reflow and the active typing-state regression. English desktop and Arabic mobile list screenshots were visually inspected; all 61 forum translation leaf keys/placeholders match, and `git diff --check` passes. Search/filter flows use development fixtures; the production API gate and existing bundle-size warning remain. Backend/database checks were not rerun for this frontend-only follow-up.

**FE-06 / FE-08 merge verification, 22 October 2026:** root lint, all 43 unit tests and the full build passed. The combined browser configuration discovers all 57 dashboard, forum and shared-interface tests. The parallel run passed 50 and failed 7; rerunning the 7 failures with `npm run test:ui --workspace=client -- --last-failed --workers=1 --timeout=180000` passed 5. Across both runs, 55 checks passed. Two existing shared confirmation-dialog checks (English Light/Dark, `shared-ui.spec.js`) remain failing around the transient disabled Cancel state / Escape behavior. The test and dialog implementation were unchanged by this merge; investigation remains open, and the combined browser suite is not fully green. The existing bundle-size warning remains. No database integration checks were rerun for this merge.

Owner Dev 5 and reviewer Dev 4 must still demonstrate the behavior together and review Arabic copy. Forum DTO/shared schemas, public reading policy, real server authorization/moderation and persistence remain unimplemented team gates; these fixture checks do not establish SYS-39/40 end-to-end acceptance. Database integration, remote CI, manual screen-reader/forced-colour checks and other browsers are outside this local frontend verification.

## Appearance, interface language and responsive acceptance

SRS SYS-53–56 and section 10.5 own behaviour; [DESIGN.md](../DESIGN.md) owns the Figma tokens, frame links, reference sizes and implementation layouts. These checks are planned, not executed browser evidence. For visual parity, use the [ten linked frames](../DESIGN.md#main-screen-references), including the flat navy hero/showcase join, sole curved transition into the course map, 50/50 account split and mobile journal order. Compare the light English screens first, then verify the required dark and Arabic adaptations.

| Area | Required checks |
| --- | --- |
| Appearance | Light/Dark on public/student/admin, passage/key feedback, dialogs/menus/charts; System follows device changes, explicit selection overrides; initial render avoids theme flash; PDF styling unchanged |
| Contrast/accessibility | Actual text/status/button/focus combinations in both themes, including hover/disabled/selected states; keyboard order/focus return, reduced motion/pressure, large text, forced colours and screen-reader labels |
| Interface locale | English/Arabic controls, help/errors/system explanations; own-name selector; Arabic `lang`/RTL shell with isolated English/LTR passage/input, key/pair labels, QWERTY geometry, emails/codes/units; reviewed translations and safe English fallback |
| Content invariants | Same exact assignment/events/spec and permitted characters before/after theme/locale changes; authored/forum content and PDF not translated; identical replay/official metrics and learning updates |
| Active sessions | Changing preferences/viewport preserves recorder/buffer/assignment; ordinary mode focus-loss/pause/deadline rules still apply; save retry retains payload and does not repeat rewards |
| Responsive | Every non-typing page and edge state at desktop/minimum desktop and 320–430px phone widths in both modes/locales; no page-wide overflow, Arabic wrapping, reachable drawer/forms/actions, 200% text size, data alternatives and contained two-dimensional tables |
| Mobile typing boundary | Practice/review/placement/test launch shows desktop/physical-English-QWERTY guidance without creating a scored touch session; existing attempts retain timing/state after resize |
| Preference persistence | System/English defaults, allowed visitor local choices, owner-only account updates, account precedence at login, reload/cross-device persistence, logout account-cache cleanup, save-failure rollback/retry |
| Partial update/privacy | Changing locale retains theme/other fields; concurrent different-field updates do not overwrite unrelated settings; invalid enum/locale denied, other-user update denied, CSRF/active-account checks, no auth/PII in visitor preference storage |

Compare desktop/mobile × Light/Dark × English/Arabic fixtures; System is a resolver test, not a third rendered palette. Record exact desktop/mobile browser versions and assistive technologies when implementation is tested; no browser is claimed verified by a Figma prototype. Theme/locale must not change the saved timezone or qualifying streak date. Keep machine-readable API values canonical while formatting display labels.

## Course expansion acceptance — required, not run

For SYS-57–64 and [decision 0008](decisions.md#0008), verify:

- Catalog hides drafts; enrollment/path access enforces ownership, version and prerequisites; repeated enrollment requests have agreed retry behavior.
- First learning entry offers placement/skip; later visits resume without repeating it; a new course reuses compatible evidence and offers targeted checks only when needed. Sparse/absent evidence cannot grant mastery, advanced prerequisites or course completion.
- Identical learner profiles can receive different practice in the same lesson as evidence changes; extra practice/reviews preserve course objectives and permitted characters. The LLM cannot decide progression, and a service outage still permits feasible fallback exercises.
- Learning in one course can inform shared skill estimates without falsely completing unrelated lessons, losing progress or duplicating XP. Exercise completion, lesson completion, placement exemptions and mastery are distinct states with auditable evidence.
- Concurrent submissions atomically save shared evidence, course progress and rewards; identical retries return the same saved effects. Changing course during an active attempt does not change that attempt.
- Publishing rejects invalid prerequisites, cycles and impossible content; editing/publishing a new version preserves old enrollments/assignments. Archival prevents new enrollment without erasing existing access/history; account deletion removes personal course progress.
- Completion follows approved objectives/checkpoints and cannot be obtained through placement alone; course completion does not silently issue a performance certificate. Existing language/theme/device and certified-test rules remain unchanged.

Map concrete behavioral tests to SYS-57–64 once exact contracts are agreed. `server/tests/fixtures/courses.js` is comment-only; it supplies no fixtures or assertions. No course implementation, test execution or acceptance is asserted by this checklist.

## Adaptive evaluation

Compare adaptive and fixed-curriculum policies with identical initial profiles, equal practice budgets and a common held-out assessment. Separate tuning from reporting profiles; run multiple random seeds and report variability. Include novices, slow-accurate, fast-inaccurate and uneven-key typists. Do not build an improvement model that rewards adaptation by definition.

Report simulator assumptions, metrics, seeds, configuration versions and limitations. Simulations validate behaviour under assumptions, not faster human learning. A consented volunteer pilot can provide usability and limited learning evidence; document sample size and duration. Confirm whether the course requires a trained model before finalising evaluation.

## Typography and shared foundations — 23 October 2026

Applied Open Sans to English UI roles, retained Noto Sans Arabic and IBM Plex Mono for Arabic and exercise roles, removed Lato from the font request, and preserved the selected palette. Shared surfaces no longer use decorative gradients or hover lifts. Buttons use short colour feedback; keyboard feedback, caret/key guidance and typing progress are immediate. Reduced motion changes apply without remounting the active attempt. Menus/dialogs retain their existing focus behaviour; no motion library or second stylesheet was added.

Client production build and client lint passed. The existing production bundle-size warning remains. The targeted shared-interface run passed all 18 browser checks with one worker: public/Student/Admin navigation in English/Arabic and Light/Dark at 320px; keyboard navigation and preference menus; increased-text Admin reflow; active session continuity across presentation/viewport/reduced-motion changes; and new Light/Dark checks for stable hover/press bounds, immediate keyboard feedback and live reduced-motion updates. Browser flows use explicit API fixtures and fallback fonts, not real accounts or database writes.

At the time of that historical check, all 70 runtime colour assignments matched the then-current brief; `git diff --check` passed. These checks do not establish full application, backend, screen-reader or cross-browser acceptance. Remaining page compositions and optional overlay/milestone animations are separate work.

Visual follow-up: the sandboxed external-font review timed out; repeating the review outside the sandbox loaded Open Sans (400/700/800) and Noto Sans Arabic (400/700/800). English desktop (1440px) and Arabic mobile (390px) screenshots were inspected in both themes with reduced motion enabled; no horizontal page overflow was detected. The landing page still has existing untranslated English copy and bidirectional punctuation in the Arabic shell. These content/direction defects remain for the landing phase; this foundation change does not claim complete landing localization. Monospace exercise font selection is preserved; no new glyph-legibility acceptance claim is made.

## Selected logo integration — 23 October 2026

Applied the first approved logo to the public header, shared Student/Admin sidebar and authenticated mobile drawer through `BrandLogo.jsx`. The production PNG is byte-identical to the selected source. Dark mode changes only the displayed wordmark to white; the blue/white symbol and English orientation are preserved. A simplified matching SVG mark replaces the tab icon, with a versioned URL to refresh the old favicon cache.

Client build/lint and six targeted browser checks passed for the final native-image renderer: public navigation at 320px in English/Light; public, Student and Admin navigation in Arabic/Dark; keyboard account navigation; and public keyboard/authentication focus recovery. Desktop English and mobile Arabic screenshots were inspected in both themes, plus the rendered SVG favicon; no horizontal page overflow was detected. These flows use API fixtures. An initial broader run hit accessibility timeouts and was stopped before finalizing the renderer; the complete browser suite was not rerun. Existing landing localization defects and the production bundle-size warning remain outside this branding change.

## Starter landing page — 23 October 2026

- Replaced the existing public landing presentation with the starter in `client/src/features/auth/LandingPage.jsx`; `AuthPages.jsx` retains its router export. Existing registration/login callbacks, public header, account forms and session providers are preserved.
- English/Arabic copy, Light/Dark themes, English/LTR example text and QWERTY artwork, 320px/768px reflow, section-link focus, account destinations, certificate navigation and reduced-motion behavior are covered by browser checks. API requests use explicit anonymous HTTP fixtures; the landing itself fetches no student/course data.
- Client build and lint passed. Seven targeted browser checks passed after fixing inverse-section heading contrast; four landing checks were repeated to capture page-top screenshots. Desktop Light/Dark and Arabic mobile screenshots were reviewed. Browser checks use fallback fonts; this change preserves the previously checked font loading configuration.
- Earlier runs had navigation/accessibility timeouts; the first completed accessibility scan also caught the corrected contrast issue. These do not establish that the entire browser suite passes. Existing production bundle-size warning remains.
- Follow-up: team review of Arabic wording and final visual direction; replace the explicitly labelled course concept when published metadata and the public library destination are available. No invented course metrics, learner counts, testimonials or live resume target are displayed. Starter illustrations are original HTML/CSS; no third-party images or animation packages were added.

### Expanded landing and footer

Added focused-practice guidance, four native FAQ disclosures, and a full-width footer with product context, section links, account actions, certificate verification and copyright. Both dictionaries include the new copy. The FAQ opens with the keyboard; there are no added animations or requests. Build/lint passed and all four landing checks passed in English/Arabic and Light/Dark, including 320px/768px reflow, automated accessibility and existing account destinations. Desktop Light and mobile Arabic Dark screenshots were reviewed. The first run caught an ambiguous test selector after adding the second section link; it was scoped to the hero and rerun successfully. Arabic wording still needs team review; the existing bundle-size warning remains.

## Login and registration design — 23 October 2026

- Updated the existing routed `AuthModal` with a branded header, start-aligned copy, larger labelled fields, password visibility, registration guidance, verification notice and a separated account-switch action. Shared tokens cover both themes; email/password entry remains LTR in Arabic. No auth routes, schemas, request shapes or backend code changed.
- Build and lint passed. Four account browser checks passed across English/Arabic and Light/Dark with intercepted API fixtures, covering invalid credentials, confirmation mismatch/focus, show/hide, mode switching, registration notice/reset, Escape, 320px reflow and automated dialog accessibility. No real accounts were created. Desktop login and mobile registration screenshots were reviewed using fallback fonts.
- The existing public keyboard/focus test initially timed out on page loading; its isolated retry passed. Five targeted checks therefore passed across two runs, not the entire browser suite. Existing bundle-size warning remains; Arabic copy still needs team wording review.

## Figma journey acceptance

Planned browser and integration checks:

- Enter as a guest from landing, login and registration. Browse the course, finish a desktop attempt, inspect the attempt metrics, replay and return. Check that no sign-in guard blocks these steps and no account history, XP or mastery is written. On mobile, check course browsing and desktop-keyboard guidance.
- After verification, take placement and compare the provisional level, reason, suggested course and eligible starting lesson to actual assessment data. Skip to the home row. A returning learner should reach their own dashboard without repeating placement.
- Open both landing menus using pointer and keyboard. Move from trigger to item, switch menus, dismiss with Escape and restore focus. Check the touch alternative.
- Exercise all four hand-guide/reduced-pressure combinations mid-passage. Assert identical input, focus position, elapsed time and scoring. Check the active key and error underline in light, dark and Arabic UI with LTR English text.
- Simulate a slow save, a lost response and retry. Preserve the passage and attempt ID and verify one official result and one reward application. Check the difference between a guest summary, a worked example and an account result.
- Compare the main screens and supplemental frames with the [design guide](../DESIGN.md). Check chart labels on neutral surfaces, full-width account artwork, map states, CTA padding, desktop/mobile reflow and non-color cues.

## FE-29 account/public/preferences browser evidence — 13 November 2026

The focused FE-29 suite passed with Chrome through the existing isolated Playwright/Vite setup:

```powershell
npm run test:ui --workspace=client -- tests/e2e/account.spec.js tests/e2e/preferences.spec.js
```

Result: **4 passed in 8.3 seconds**. The checks cover generic invalid-login messaging without account disclosure, successful authenticated Dashboard/Logout actions, logout cleanup, keyboard focus containment and axe checks on a 390px viewport, visitor preference restoration, account preference precedence at sign-in, failed partial preference save with explicit retry, Arabic RTL, Light/Dark themes, and mobile no-overflow validation.

The browser/version is the Playwright `channel: 'chrome'` configured in [client/playwright.config.js](../client/playwright.config.js); the run date is 13 November 2026. API requests are intercepted by the tests, so these checks prove UI state transitions and request boundaries without writing developer accounts or preferences. Real PostgreSQL authentication and persistence remain covered by the server integration suite; cross-browser and human screen-reader review remain open.

## BE-25 full-product acceptance and academic handoff — 13 December 2026

Executed end-to-end acceptance across live Express + PostgreSQL (`typeflow_test`), unit tests, reviewed content validation, reproducible simulation, production build, and Chrome Playwright E2E, and published the complete `SYS-1`–`SYS-64` traceability matrix, 5-reviewer demo script, i18n audit, and unresolved release-blocker register in [acceptance-handoff.md](acceptance-handoff.md).

| Gate | Measured result (13 Dec 2026) |
| --- | --- |
| `npm run lint` | Passed (0 errors, 0 warnings) |
| `npm test` | **235/235 passed** across 33 auto-discovered unit files |
| `npm run content:validate` | Passed (`content-v1`: 6 key groups, 2 themes, 2 word lists, 6 blocked words, 2 reviewed courses) |
| `npm run test:integration` | **38/38 passed** across 15 PostgreSQL integration files (including `analytics-deletion.test.js` and `full-product-acceptance.test.js`) |
| `npm run simulate` | Passed (`be23-sim-v1`, 8 seeds, 24 equal sessions / 2,400 chars per policy) |
| `npm run build` | Passed (Prisma generate + Vite build + `node --check server/src/server.js`; known >500 kB chunk warning remains) |
| `npm run test:ui --workspace=client -- --workers=1 ...` | **42/42 passed** (12 core Chrome E2E specs in 1.5 m using intercepted API fixtures) |
| EN/AR dictionary audit | `en.json` 1,020 leaf keys vs `ar.json` 963 leaf keys (**58 EN keys** fall back to English; 1 extra `test.consent` key in `ar.json`; native Arabic review open) |
| Explicit unresolved blockers | BE-20 (certificate issuance/list/PDF/revocation), BE-24 (deployment/load/backup restore drill), live volunteer pilot, Edge/Firefox & human screen-reader checks |

## FE-35 Course Library, Path & Authoring Acceptance Suites

Playwright acceptance suites added for course discovery/paths and admin course authoring:
- **Student Course Journey:** [client/tests/e2e/courses.spec.js](../client/tests/e2e/courses.spec.js) (published catalog without drafts, search/filter/reset, enrollment, syllabus detail, resumable path node states, server-authoritative progression notice, active session collision guard, and Arabic RTL 320px axe checks).
- **Admin Authoring & Publication:** [client/tests/e2e/course-authoring.spec.js](../client/tests/e2e/course-authoring.spec.js) (admin role guard, draft metadata/unit/lesson authoring, Novice/Experienced preview without rewards, immutable publication confirmation, successor draft branching, `409` stale-edit conflict recovery, and dark mode axe checks).
- **Manual Fixture Runner:** Interactive review harness at `client/tests/fixtures/courses.html` (`npm run dev:client` ➔ `/tests/fixtures/courses.html`).
- **Verification Status:** Unit & contract tests in [server/tests/unit/courses.test.js](../server/tests/unit/courses.test.js) and [server/tests/unit/admin-courses.test.js](../server/tests/unit/admin-courses.test.js) run via `npm test`, covering `validateCourseGraph` (cycles, unreachable nodes, impossible fallbacks), schema validation, concurrency conflicts, and publication transitions. Browser checks use development fixtures and intercepted `/api/v1/**` responses; real PostgreSQL persistence and live backend integration remain deferred to `BE-11`, `BE-12`, `BE-14`, and `BE-15`.
