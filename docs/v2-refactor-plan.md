# TypeFlow v2 Sequential Task List

**Status:** Scope frozen via [Decision 0014](decisions.md#0014) (16 December 2026) — Task 1 complete; Tasks 2–18 proceed sequentially without conflicts.

Tasks are ordered strictly by dependency so each task can be completed and merged sequentially without conflicts.

---

## Conflicts Between Current Code / SRS and This Plan

Review and confirm these differences before starting Task 1:

1. **Google OAuth (`SYS-1–8`, SRS §2.2, `DESIGN.md` §1, `api-contract.md`):** Current docs and backend explicitly forbid Google sign-in and require `User.passwordHash` on every account. Adding Google OAuth 2.0 requires making `passwordHash` nullable, adding `googleId` and `authProvider`, defining verified-email account-linking rules, and supporting passwordless account deletion while preserving httpOnly JWT cookies, `AuthSession` revocation, and CSRF.
2. **LLM Restricted to Practice & Review Only (`SYS-63`, SRS §9.6, `BE-14`):** Current backend runs course lessons through the shared cache/LLM/fallback pipeline (`server/src/modules/sessions/service.js`). Restricting LLM calls strictly to `practice` and `review` means courses must serve authored/deterministic lesson text only (zero LLM calls in courses).
3. **Removing Forum & Timed Tests (`SYS-36`, `SYS-39`, `SYS-40`):** Current codebase has implemented Forum backend (`server/src/modules/forum/`), Prisma tables (`ForumThread`, `ForumPost`, `ForumReport`), Forum UI (`ForumView.jsx`), Admin Moderation tab, and Timed Test mode (`mode: 'timed'`, `TestsView.jsx`). Removing them requires dropping the tables, deleting routes/UI/translations, updating `users/deletion.js`, and updating unit/integration/E2E tests. *(Dictation check: confirms "form" = Community Forum and "test" = Timed Tests, not automated tests.)*
4. **Typing Games & Contest Mode (SRS §2.2, `DESIGN.md` §1):** Current SRS lists games, multiplayer, and leaderboards as out of scope. Adding the Chicken-Invaders-style typing game and Contest mode requires deciding whether game scores stay separate from adaptive key mastery and whether to add a `GameScore` table for signed-in high scores.
5. **Expanded Registration (`packages/shared/src/auth.js`, `AuthPages.jsx`):** Current `registerSchema` only collects `email`, `password`, and optional `confirmPassword` (not even `name`). Expanding registration requires schema/DTO updates and deciding which new fields are required vs optional.
6. **Guest Mode (`Decision 0010`):** Approved conceptually in `DESIGN.md`, but not implemented in runtime routes or `router.jsx`. Allowing unauthenticated Practice & Games requires new guest routes/guards that block Dashboard, Courses, Progress, Achievements, and Profile without breaking existing auth redirects.
7. **Unified User Progress (`GET /progress`, `ProgressView.jsx`):** Current `GET /progress` returns only practice/review sessions and `KeyStat`, while `CourseEnrollment` progress lives under `/users/me/enrollments`. Unifying them requires extending the progress DTO/UI to show Practice + Course progress together while keeping `KeyStat` shared.
8. **Real-Product Admin Panel (`FE-18`, `FE-23`, `AdminView.jsx`):** Current Admin UI still relies partly on frontend development fixtures (Users, Content, Settings) even though backend APIs (`BE-12`, `BE-21`, `BE-22`) exist, and has a placeholder Moderation tab. Wiring Admin to live PostgreSQL APIs and adding a live Audit Log tab removes all fake fixtures.
9. **Additional Public Pages & Landing Games Brief (`DESIGN.md` §9.3, `design-parity.test.js`):** Current `design-parity.test.js` enforces the exact 9-section order on `LandingPage.jsx`. Adding a Games preview section and new public pages (`About Us`, `Games`, `Privacy / How It Works`) requires updating the landing section parity test alongside `LandingPage.jsx` and `PublicHeader.jsx`. *(Dictation check: confirms "other badges other than the landing page" = additional public pages.)*
10. **Diagrams & SDD (`docs/diagrams.md`):** Existing diagrams reflect the pre-v2 architecture (including Forum, Timed Tests, and LLM in courses, and missing Google OAuth, Games, and Guest Mode). They must be audited and regenerated after code changes before writing `docs/sdd.md`.

---

## Ordered Tasks

### 1. Freeze Scope & Record Decisions — ✅ Completed (2026-12-16)
- Confirmed dictation clarifications: remove **Community Forum** (`SYS-39–40`) and **Timed Tests** (`SYS-36`); add public pages (**About Us**, **Games**, **Privacy / How It Works**); persist signed-in game/contest high scores in **`GameScore`** (separate from adaptive `KeyStat`); confirmed registration fields (**Required:** `name`, `email`, `password` + `confirmPassword`; **Optional with defaults:** unique `username`, `timezone`, `experienceLevel`, `targetWpm`, `dailyGoalMinutes`).
- Recorded all v2 scope changes in [docs/decisions.md](decisions.md#0014) (`Decision 0014`) and [docs/srs.md](srs.md) (v1.5, `SYS-65–69`, updated `SYS-63`, retired `SYS-36`/`SYS-39`/`SYS-40`).

### 2. Remove Forum & Timed Tests (Backend & Shared) — ✅ Completed (PR #53)
- Removed `server/src/modules/forum/`, forum routes in `server/src/routes.js`, `forumWriteLimiter`, forum seeding, and forum cleanup branches in `server/src/modules/users/deletion.js`.
- Removed `mode: 'timed'` from `packages/shared/src/enums.js`, `session.js`, `modeRules.js`, `analytics.js`, `dashboard.js`, `stats.js`, and `server/src/modules/sessions/`.
- Updated affected server unit and PostgreSQL integration tests.

### 3. Remove Forum & Timed Tests (Frontend) — ✅ Completed (PR #54)
- Removed `client/src/features/forum/`, `client/src/api/forum.js`, `client/src/features/tests/`, `/forum` and `/tests` routes in `client/src/app/router.jsx`, sidebar items in `StudentShell.jsx`, and the Moderation tab in `AdminView.jsx`.
- Removed unused forum/test translation keys from `en.json` and `ar.json` with 100% EN/AR leaf-key parity, and updated affected E2E tests.

### 4. Review Database Schema & Export Clean SQL — ✅ Completed (2026-12-17)
- Audited every model, foreign key, index, cascade, and constraint in `server/prisma/schema.prisma` (added supporting indexes on `KeystrokeLog(expiresAt)` and `AdminAuditLog(createdAt / adminId, createdAt)`).
- Dropped `ForumThread`, `ForumPost`, and `ForumReport` (and removed `packages/shared/src/forum.js`).
- Updated `User` for expanded registration fields (`username`, `experienceLevel`) and Google OAuth (`googleId`, `authProvider`, nullable `passwordHash`).
- Added `GameScore` table (`onDelete: Cascade` on `User`, indexed by `(userId, gameType, createdAt)` and `(gameType, mode, score)`).
- Created additive migration `server/prisma/migrations/20261217000000_v2_schema_oauth_games_drop_forum/migration.sql` and exported clean reference SQL schema to `server/prisma/schema.sql` (fresh PostgreSQL `prisma migrate deploy` & `db:seed` verified via GitHub Actions CI).

### 5. Expand Registration (Backend & Shared) — ✅ Completed (2026-12-17)
- Added `experienceLevelSchema` (`packages/shared/src/enums.js`) and shared reusable `timezoneSchema`, `targetWpmSchema`, `dailyGoalMinutesSchema`, and `usernameSchema` validators (`packages/shared/src/settings.js`).
- Extended `registerSchema` (`packages/shared/src/auth.js`) with required `name`, `email`, `password`, and `confirmPassword` plus optional `username` (blank input normalized to `undefined`), `timezone` (`"UTC"`), `experienceLevel` (`"beginner"`), `targetWpm` (`40`), and `dailyGoalMinutes` (`10`) while stripping unknown fields like `role`.
- Updated `server/src/modules/auth/service.js` to persist all expanded registration fields (`authProvider: 'local'`, `role: 'STUDENT'`) and distinguish `P2002` conflicts between `409 USERNAME_TAKEN` and `409 EMAIL_REGISTERED`, and updated `publicUser` / `publicUserSchema` and `users/service.js` to expose and protect `username` and `experienceLevel`.
- Added unit tests (`server/tests/unit/auth-registration.test.js`) and updated unit/integration registration tests (`migrated-logic.test.js`, `features.test.js`).

### 6. Implement Google OAuth 2.0 Authentication (Backend) — ✅ Completed (2026-12-17)
- Added optional `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL` environment configuration in `server/src/config/env.js` and `server/.env.example`.
- Implemented official Google OAuth 2.0 + OIDC PKCE and JWKS RS256 ID-token verification in `server/src/integrations/oauth/google.js` (strict `iss`, `aud`, `nonce`, and `email_verified === true` enforcement with signed HttpOnly `oauth_state` cookie).
- Added `/api/v1/auth/google` and `/api/v1/auth/google/callback` routes (`server/src/modules/auth/routes.js`) and `loginWithGoogle` (`server/src/modules/auth/service.js`) supporting new user creation, safe verified-email account linking (rejecting unverified conflicts with `409 EMAIL_UNVERIFIED_CONFLICT`), revocable `AuthSession`, httpOnly JWT cookie, and CSRF token issuance.
- Updated `deleteAccountSchema`, `publicUserSchema`/`publicUser` (`authProvider`, `hasPassword`), `auth/service.js` `login`, and `users/service.js` (`remove`, `changePassword`, `requestEmailChange`) to support passwordless OAuth-only account deletion and safe guards, verified with unit tests in `server/tests/unit/google-oauth.test.js`.

### 7. Verify Real Email Delivery (Nodemailer) — ✅ Completed (2026-12-17)
- Audited and upgraded `server/src/integrations/mailer/index.js` (`buildTransportOptions`, `SMTP_SECURE` auto/true/false, `greetingTimeout`, automatic `requireTLS` for authenticated remote STARTTLS, `.verify()` and `.close()` helpers) alongside local Mailpit support.
- Replaced the placeholder `server/src/integrations/mailer/templates.js` with XSS-safe HTML + plain-text templates (`verificationEmail`, `passwordResetEmail`, `emailChangeEmail`) and wired them into `server/src/modules/auth/service.js` and `server/src/modules/users/service.js`.
- Added `server/src/scripts/verify-mail.js` for safe redacted SMTP verification/smoke sends and `server/tests/unit/mailer.test.js` verifying transport options, escaping, and real SMTP wire delivery over loopback.

### 8. Verify Live LLM & Adaptive Engine + Restrict LLM to Practice & Review Only — ✅ Completed (2026-12-17)
- Added `isLlmPermittedForSpec()` guard in `server/src/modules/generation/service.js` and explicit `allowLlm` gating + optional validated authored-text support in `server/src/modules/sessions/service.js` so **LLM generation runs strictly in standalone `practice` and `review`**, while **courses (`mode: 'lesson'` and course-bound practice) serve authored/deterministic text only** with zero LLM calls and no LLM-cache reuse.
- Added `server/tests/unit/llm-mode-restriction.test.js` verifying zero LLM calls on lessons/courses alongside standalone LLM generation, retry, caching, and fallback, plus `server/src/scripts/verify-llm.js` for redacted live LLM smoke verification.
- Verified content validation (`npm run content:validate`), adaptive/spaced-review/generation unit suites (`npm test`), and linter (`npm run lint`).

### 9. Build Unified User Progress API (Practice + Courses) — ✅ Completed (2026-12-17)
- Extended `packages/shared/src/stats.js` `progressResponseSchema` with `enrollments` reusing `enrollmentSummarySchema`, and updated the bounded `/progress` contract docs.
- `GET /api/v1/progress` (`server/src/routes.js`) now composes completed session summaries, the single shared QWERTY `KeyStat` profile and owned enrollment/lesson progress from `courses.myEnrollments()`.
- Added unit contract checks (accepting unified payloads and rejecting missing/invalid enrollments) and PostgreSQL integration coverage asserting unified progress matches `/users/me/enrollments`, shares key evidence with `/path`, enforces student access and isolates accounts; updated client/E2E progress fixtures.

### 10. Build Typing Games Module (Chicken-Invaders-Style + Contest Mode)
- Create `client/src/features/games/` with a modular architecture so future game ideas plug in easily.
- Implement a fast-typing Chicken-Invaders-style arcade game (descending word/letter targets, combo multiplier, escalating waves, lives/shield, score summary, reduced-motion support) and a Contest / Challenge mode (timed/seeded high-score challenge).
- Keep game scores separate from adaptive key mastery.

### 11. Build Guest Mode (Practice & Games Without Account) — 🟡 Practice Completed (2026-12-17; Games pending Task 10)
- Opened `/practice` (`PracticeSetup`) to unauthenticated visitors inside `PublicLayout` (no dashboard sidebar shown to guests; `/guest/practice` redirects to `/practice`), while Dashboard, Courses, Review, Progress, Achievements, and Profile remain gated behind sign-in.
- Reuses `TypingSessionPage` + `OfficialResult` with curated passages (`client/src/features/guest/guestPassages.js`), instant local metrics (Net WPM, Raw/Final Accuracy), honest *"Guest attempt · not saved"* labeling, zero protected session API calls, desktop physical-keyboard viewport guidance, and English/Arabic + Light/Dark parity.
- Added unit tests (`client/tests/unit/guest-mode.test.js`) and Playwright E2E tests (`client/tests/e2e/guest-mode.spec.js`). Guest Games entry will be wired once Task 10 lands.

### 12. Add Public Pages & Update Landing Page — 🟡 Non-Games Completed (2026-12-17; Games page & Landing preview pending Task 10)
- Created `client/src/features/public/AboutPage.jsx` (`/about`) and `client/src/features/public/PrivacyHowItWorksPage.jsx` (`/privacy` and `/how-it-works`) and linked them in `PublicHeader.jsx` and the landing footer (`LandingPage.jsx`).
- Wired expanded Registration fields (`name`, optional `username`, `experienceLevel`, `targetWpm`, `dailyGoalMinutes`, `timezone`) and the **Continue with Google** button in `client/src/features/auth/AuthPages.jsx`, plus all new routes and `en.json`/`ar.json` translations with 100% EN/AR parity and E2E coverage (`client/tests/e2e/public-pages.spec.js`).
- Remaining for Task 10 handoff: add the **Games preview brief** section to `LandingPage.jsx` and the public `Games` page under `client/src/features/public/`.

### 13. Build Unified User Progress UI — ✅ Completed (2026-12-17)
- Added `summarizeCourseProgress()` in `client/src/features/progress/hooks/useProgress.js` to aggregate owned course enrollments, completed courses, total lessons completed, and overall course completion percentage from `GET /api/v1/progress`.
- Updated `client/src/features/progress/ProgressView.jsx` with the **Course Progress & Completions** section displaying enrollment summary metrics, per-course progress bars, status badges, next-lesson/completion details, and direct Continue/Review course links alongside Practice/Review trends and the shared QWERTY key heat map.
- Added matching EN/AR translations (`en.json`, `ar.json`) with 100% leaf-key parity and Playwright E2E coverage (`client/tests/e2e/progress.spec.js`).

### 14. Clean & Wire Real-Product Admin Panel — ✅ Completed (2026-12-18)
- Deleted dead `client/src/features/admin/components/ForumModeration.jsx` leftover from Task 3.
- Added shared Zod contracts (`adminAuditLogFiltersSchema`, `adminAuditLogEntrySchema`, `adminAuditLogListSchema`), backend `GET /api/v1/admin/audit-logs` (`server/src/modules/admin/routes.js` & `service.js`), and live frontend `useAdminAuditLogs` + `AuditLogPanel.jsx` wired into `AdminView.jsx`.
- All 6 Admin tabs (**Overview / Analytics**, **Courses**, **Users**, **Content**, **Learning Settings**, and **Audit Log**) are wired to live PostgreSQL APIs with EN/AR translations and WCAG 2.2 AA verification.

### 15. Global Frontend Design & Cleanliness Pass
- Audit and polish all pages (`Landing`, `About`, `Games`, `Auth`, `Dashboard`, `Courses`, `Practice`, `Review`, `Progress`, `Achievements`, `Profile`, `Admin`) in Light & Dark modes and English & Arabic (RTL/LTR).
- Remove dead styles/components and verify WCAG 2.2 AA contrast and mobile reflow.

### 16. Audit & Update All Diagrams (`docs/diagrams.md`)
- Review every Activity, Sequence, Class, and ERD Mermaid diagram against the final codebase and schema.
- Remove Forum/Timed/Certificate leftovers and add Google OAuth, Guest Mode, Games, LLM-only-Practice/Review, and Unified Progress.

### 17. Write the Formal SDD (`docs/sdd.md`)
- Author the complete Software Design Document using the verified diagrams, clean SQL schema, v2 API contract, adaptive/LLM engine design, Games/Guest architecture, and security/OAuth design.

### 18. Full QA & Production Deployment
- Run full verification (`npm run lint`, `npm test`, `npm run content:validate`, `npm run test:integration`, `npm run build`, and Playwright E2E suite).
- Deploy PostgreSQL, Express API, and React client with production env vars (`DATABASE_URL`, `JWT_SECRET`, `CLIENT_URL`, `GOOGLE_*`, `SMTP_*`, `LLM_*`), HTTPS `Secure` cookies, CORS allowlist, and `prisma migrate deploy`.
- Run a live production smoke test covering Google OAuth, real email delivery, live LLM practice, deterministic courses, guest games, unified progress, and Admin.
