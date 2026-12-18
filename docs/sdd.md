# Software Design Document (SDD) — TypeFlow (v2.0)

- **Institution:** Misr International University — Fall 2026
- **Prepared by:** Shahd Waleed Samy, Mahmoud Sayed, Giovanni Emil, Jonathan Amir, Merna Husam
- **Version:** 2.0 (v2 Production Baseline — 18 December 2026)
- **Primary Sources:** [SRS v1.5](srs.md), [Decision 0014](decisions.md#0014), [Architecture](architecture.md), [System Diagrams](diagrams.md), [`server/prisma/schema.prisma`](../server/prisma/schema.prisma)
- **Submission PDF:** [`docs/TypeFlow-SDD-v2.pdf`](TypeFlow-SDD-v2.pdf)

---

## Project plan and task distribution

### Development milestones

| Phase / milestone | Main activities | Deliverable | Planned start | Planned finish |
| --- | --- | --- | --- | --- |
| 1. Design | Finalize SRS v1.5, UML/ERD diagrams, 22-table active schema, API contracts, and UI design tokens | Design baseline (SRS, SDD, ERD) | 01 Oct 2026 | 20 Oct 2026 |
| 2. Setup | Monorepo workspaces (`client/`, `server/`, `packages/shared/`), Docker PostgreSQL, Prisma 7, CI | Working skeleton & CI pipeline | 21 Oct 2026 | 05 Nov 2026 |
| 3. Implementation | Auth (local + Google OAuth 2.0), pure replay scoring, adaptive engine, LLM + fallback, courses, gamification | Core backend & frontend modules | 06 Nov 2026 | 04 Dec 2026 |
| 4. Integration | Wire React SPA to Express REST API, unified `/progress`, Guest Practice, live Admin Courses/Users/Audit | Integrated full-stack application | 05 Dec 2026 | 14 Dec 2026 |
| 5. Testing / refactoring | 293 unit tests, PostgreSQL integration tests, Playwright E2E, v2 scope cleanup (retire Forum/Timed) | Verified v2 release candidate | 15 Dec 2026 | 17 Dec 2026 |
| 6. Delivery | Neon PostgreSQL + Vercel deployment, Gmail SMTP & Google OAuth smoke tests, final SDD & demo | Final production release | 18 Dec 2026 | 18 Dec 2026 |

### Task distribution

| Task / feature | Responsible student | Estimated effort | Status |
| --- | --- | --- | --- |
| Backend architecture, Prisma PostgreSQL schema, Auth (JWT/CSRF, Google OAuth 2.0, Gmail SMTP), Session lifecycle & Neon/Vercel deployment | Shahd Waleed Samy | 65 hrs | Completed |
| Course authoring & lesson editor, curated course content seeding, Admin Courses/Users cleanup, and course validation | Mahmoud Sayed | 50 hrs | Completed |
| React SPA screens (Dashboard, Typing UI, QWERTY Finger Guide, Progress, Achievements), EN/AR localization & Light/Dark tokens | Giovanni Emil | 50 hrs | Completed |
| Pure scoring/replay engine, adaptive mastery & spaced review rules, LLM practice/review pipeline & deterministic fallback | Jonathan Amir | 45 hrs | Completed |
| Shared Zod DTO contracts, Guest Mode Practice, Public Pages (About, Privacy/How It Works), unit & E2E verification | Merna Husam | 40 hrs | Completed |

---
## 1. Introduction

### 1.1 Purpose
This Software Design Document (SDD) defines the software architecture, design patterns, behavioural and structural models, physical 22-table active PostgreSQL database design, user interface screens, and unit testing design of **TypeFlow** against the deployed v2 application.

### 1.2 Project overview
TypeFlow is an adaptive English touch-typing learning platform built with React 19 + Tailwind CSS (Light/Dark, EN/AR RTL/LTR), an Express/Node.js 24 REST API, shared Zod schemas and metric formulas (`@typeflow/shared`), and PostgreSQL 16 (Neon) managed via Prisma 7. Authoritative server-side event replay computes official WPM/accuracy metrics and updates `KeyStat`, rewards, and `CourseEnrollment` atomically under a user row lock. Bounded LLM generation runs strictly in standalone `practice` and `review` (`SYS-63`), while courses serve validated authored/deterministic text only.

### 1.3 Scope
- **In scope:** Local email/password auth with expanded registration and Gmail SMTP verification; Google OAuth 2.0 + OIDC PKCE; optional placement; deterministic/authored versioned courses; adaptive practice and spaced review (LLM + cache + fallback); Guest Practice (`/practice`); unified Practice + Course progress (`/progress`); gamification (XP, levels, daily goals, streaks, badges); public pages (`/about`, `/privacy`); live Admin tools (Users, Courses, Audit Logs); Light/Dark and EN/AR UI.
- **Out of scope:** Mobile/touch typing, non-QWERTY layouts, Community Forum (`SYS-39–40`, retired), Timed Tests (`SYS-36`, retired), Certificates (removed), payments, multiplayer, and native mobile apps.

### 1.4 Definitions and abbreviations
- **SRS / SDD:** Software Requirements Specification (v1.5) / Software Design Document (v2.0)
- **WPM (Gross / Net):** Gross = `(bufferLength / 5) / activeMinutes`; Net = `max(0, Gross - uncorrectedErrors / activeMinutes)`
- **Raw / Final Accuracy:** Raw = `correctInserts / totalInserts` (gates progression); Final = `finalCorrect / bufferLength`
- **OIDC / PKCE:** OpenID Connect with Proof Key for Code Exchange + RS256 JWKS verification (Google OAuth 2.0)
- **CSRF / HttpOnly JWT:** CSRF token paired with an HttpOnly, Secure cookie backed by revocable `AuthSession`

---

## 2. Design patterns

The table below documents the GoF design patterns implemented in TypeFlow, classified by intent (**Creational**, **Structural**, and **Behavioral**) with their participating modules and engineering justification.

| Pattern (Category) | Where it is used | Problem addressed | Justification |
| --- | --- | --- | --- |
| **Factory Method** *(Creational)* | `createApp`, `createAuthService`, `createSessionService`, `createMailer` | Direct construction with hard-coded DB, clock, randomness, or SMTP dependencies prevents isolation and testing | Centralizes object creation and dependency injection (`database`, `now()`, `random()`, `sendMail`) for deterministic unit tests and clean wiring |
| **Singleton** *(Creational)* | `server/src/db/prisma.js` (shared `PrismaClient`), `server/src/utils/logger.js` | Opening multiple database pools or logger instances exhausts PostgreSQL connections under load | Guarantees a single shared Prisma connection pool and consistent structured logging across the Express runtime |
| **Builder** *(Creational)* | `SpecBuilder.buildSpec()` (`server/src/modules/adaptive/buildSpec.js`) | Constructing a `GenerationSpec` requires assembling allowed keys, focus pairs, length window, difficulty, and relaxations | Builds complex validated `GenerationSpec` objects step-by-step and fails closed if constraints are infeasible |
| **Adapter** *(Structural)* | `GoogleOAuthClient`, `LlmClient`, `createMailer` (`server/src/integrations/*`) | External Google OIDC, OpenAI/Gemini LLM, and Nodemailer SMTP APIs expose incompatible interfaces | Adapts each third-party service behind a clean internal interface so domain and application services stay provider-independent |
| **Strategy** *(Behavioral)* | `GenerationService.generateForSpec` (Cache / LLM / Fallback) & `packages/shared/src/modeRules.js` | Different typing modes and LLM availability states require interchangeable text-generation and scoring policies | Encapsulates each generation and mode-rule strategy; `isLlmPermittedForSpec()` cleanly restricts LLM to standalone `practice` and `review` |
| **Observer** *(Behavioral)* | React Context & TanStack Query (`AuthContext`, `ThemeContext`, `useDashboard`, `useProgress`) | Multiple UI components (header, sidebar, dashboard, typing screen) must react immediately to auth, theme, or progress updates | Subscribers automatically re-render when shared state or server query caches change without tight component coupling |
| **Command** *(Behavioral · Idempotent)* | `SessionService.submit` (`payloadHash`) & `XpEvent.eventKey` | Network retries or double-clicks can duplicate XP, streaks, or lesson completions | SHA-256 `payloadHash` returns the saved result on identical retries (`409` on mismatch); unique `(userId, eventKey)` deduplicates XP |

---

## 3. System modeling and design viewpoints

All behavioural and structural diagrams model the deployed v2 TypeFlow system with consistent actor, use-case, service, operation, and physical table names. Full Mermaid source diagrams for Activity, Sequence, Class, and ERD views are maintained in [`docs/diagrams.md`](diagrams.md), and print-ready vector figures are included in [`docs/TypeFlow-SDD-v2.pdf`](TypeFlow-SDD-v2.pdf).

### 3.1 System context diagram

TypeFlow (`Process 0.0`) interacts with three human actors (**Guest**, **Student**, **Admin**) and three external integration services (**Google OAuth 2.0**, **External LLM API** restricted strictly to standalone `practice` and `review`, and **SMTP Email Service**). All external network calls execute outside PostgreSQL row-lock transactions.

```mermaid
flowchart LR
    Guest["Guest (Unauthenticated Visitor)"]
    Student["Student (Authenticated Learner)"]
    Admin["Admin (Platform Manager)"]
    TF(("0.0 TypeFlow\nv2 React + Express + Prisma"))
    OAuth["Google OAuth 2.0\n(OIDC + PKCE + JWKS)"]
    LLM["External LLM API\n(Practice & Review Only)"]
    SMTP["SMTP Email Service\n(Gmail SMTP / Mailpit)"]

    Guest -- "Register, Login, Password Reset, Guest Practice" --> TF
    TF -- "Public Pages, Course Catalog, Local Guest Metrics" --> Guest
    Student -- "Mode/Course Select, Keystroke Events, Profile & Prefs" --> TF
    TF -- "Validated Passages, Official WPM, Unified Progress, XP & Badges" --> Student
    Admin -- "User Actions, Course Authoring, Publish / Archive Versions" --> TF
    TF -- "Audit Logs, User Summaries, Validation & Analytics" --> Admin

    TF -- "PKCE Auth Request & Token Exchange" --> OAuth
    OAuth -- "Signed RS256 ID Token (googleId, verified email)" --> TF
    TF -- "Bounded GenerationSpec Prompt (Practice & Review Only)" --> LLM
    LLM -- "Candidate Practice Text (Validated Before Serving)" --> TF
    TF -- "Verification, Password Reset & Email-Change Emails" --> SMTP
    SMTP -- "SMTP Delivery Ack (Outside DB TX)" --> TF
```

### 3.2 Use case summary

| Use case ID / name | Primary actor | Goal | Related SRS requirement(s) |
| --- | --- | --- | --- |
| **UC-01** Register, Verify & Log In | Guest | Create local account with SMTP verification or sign in via Google OAuth 2.0 PKCE | `SYS-1–SYS-8`, `SYS-65` |
| **UC-02** Browse Public Pages & Guest Practice | Guest | View Landing, About, Privacy/How It Works, Course Catalog, and run local Guest Practice | `SYS-67`, `SYS-69` |
| **UC-03** Take or Skip Placement | Student | Assess baseline A–Z typing proficiency or skip to home-row starter groups | `SYS-19–SYS-21`, `SYS-58` |
| **UC-04** Enroll & Complete Course Lessons | Student | Enroll in published versioned courses and complete deterministic/authored lessons | `SYS-57–SYS-64` |
| **UC-05** Adaptive Practice & Spaced Review | Student | Practise weak keys/pairs or due mastered keys with validated LLM/cache/fallback text | `SYS-22–SYS-35`, `SYS-63` |
| **UC-06** View Unified Progress & Rewards | Student | Inspect combined Practice + Course progress, QWERTY heat map, XP, streaks, and badges | `SYS-37–SYS-38`, `SYS-68` |
| **UC-07** Manage Profile & Preferences | Student | Update name, username, goals, Light/Dark theme, EN/AR locale, password, or delete account | `SYS-9–SYS-12`, `SYS-53–SYS-56` |
| **UC-08** Manage Users & Sessions | Admin | Search users, create admins, deactivate accounts (protecting last admin), and revoke sessions | `SYS-41–SYS-43` |
| **UC-09** Author & Publish Courses | Admin | Create draft course versions, author lessons/texts, validate, preview, publish, and archive | `SYS-57–SYS-62` |
| **UC-10** Review Audit Logs | Admin | Inspect chronological `AdminAuditLog` entries for accountability and security review | `SYS-44–SYS-46` |

### 3.3 Key use case description (`UC-05`)

| Field | Description |
| --- | --- |
| **ID and name** | **UC-05: Complete an Adaptive Typing Session & Commit Official Result** |
| **Primary actor(s)** | Student (Primary); External LLM API (Secondary, strictly for standalone `practice`/`review`) |
| **Preconditions** | Student is authenticated with an active, verified account (valid HttpOnly JWT cookie + CSRF token) on a desktop viewport (`>= 1024 px`) with a physical English QWERTY keyboard. Active `SettingVersion` and valid `ContentBundle` exist. |
| **Trigger** | Student selects a learning mode (`practice`, `review`, `lesson`, or `placement`), starts a session, and types the assigned passage to completion. |
| **Main success flow** | 1. Browser sends `POST /api/v1/sessions` with cookie and CSRF token.<br>2. Server validates auth/role/schema, loads active settings and validated content, locks the `User` row briefly to read `KeyStat` and course context, and builds a feasible `GenerationSpec`.<br>3. For standalone `practice`/`review`, `GenerationService` resolves text via Cache → Bounded LLM → Deterministic Fallback; for courses (`lesson`), it validates authored/deterministic text with zero LLM calls.<br>4. Server persists `TypingSession` (`status = 'created'`) with captured rules and returns `201 Created`.<br>5. Browser renders passage and QWERTY finger guide, records monotonic keystroke events, and displays provisional metrics.<br>6. On completion, browser sends `POST /api/v1/sessions/:id/submit` with canonical events and `finishTimeMs`.<br>7. Server hashes payload (SHA-256), begins an atomic PostgreSQL transaction with `SELECT ... FOR UPDATE` on `User`, replays events via `ScoringEngine`, updates `KeyStat` mastery/unlocks, applies deduplicated XP/streaks/badges, updates `CourseEnrollment` if bound, saves `TypingSession` + `KeystrokeLog`, commits, and returns `200 OK` Official Result DTO. |
| **Alternative / exception flows** | - **Identical retry:** Matching `payloadHash` on completed session returns saved Official Result without duplicating XP.<br>- **Conflicting retry:** Different `payloadHash` on completed session rolls back and returns `409 SESSION_CONFLICT`.<br>- **Invalid/tampered log:** Replay or speed/active-time policy fails → rollback and `422 INVALID_SUBMISSION`.<br>- **LLM timeout/unavailable:** Automatically falls back to validated deterministic text.<br>- **Unmet mode guard:** `409 NO_REVIEWS_DUE`, `409 PLACEMENT_UNAVAILABLE`, or `409 PREREQUISITES_UNMET`. |
| **Postconditions** | Official metrics, per-key mastery/review updates, deduplicated XP/badge records, and course lesson completion are persisted atomically; raw keystroke log is scheduled for retention expiry. |

### 3.4 Behavioural and structural diagrams

- **Activity diagrams:** [2.1 Prepare and issue a typing assignment](diagrams.md#21-prepare-and-issue-a-typing-assignment) and [2.2 Submit, score and commit a result](diagrams.md#22-submit-score-and-commit-a-result)
- **Sequence diagrams:** [3.1 Start a session and obtain validated text](diagrams.md#31-start-a-session-and-obtain-validated-text) and [3.2 Submit a session and persist the official result](diagrams.md#32-submit-a-session-and-persist-the-official-result)
- **Class diagram:** [4. Class diagram](diagrams.md#4-class-diagram)

### 3.5 Class and module responsibility mapping

| Class / module | Responsibility | Key attributes / state | Key operations |
| --- | --- | --- | --- |
| `AuthService` | Local registration, Gmail SMTP verification, password reset, Google OAuth 2.0 login & safe account linking | `database`, `config`, `sendMail`, `now` | `register()`, `verify()`, `login()`, `loginWithGoogle()`, `logout()`, `reset()` |
| `SessionService` | Unified lifecycle across all 4 server modes; idempotent submit & atomic commit | `database`, `generationService`, `now`, `random` | `start()`, `submit()`, `abandon()`, `history()`, `get()` |
| `GenerationService` | Mode-gated text generation (LLM strictly in standalone `practice`/`review`), caching & attempt logging | `client`, `textCache`, `totalBudgetMs` | `isLlmPermittedForSpec()`, `generateForSpec()`, `attachSessionAttempts()` |
| `ScoringEngine` | Pure keystroke validation, authoritative event replay, WPM/accuracy & per-key/pair evidence | Pure stateless module | `scoreSession()`, `validateLog()`, `replay()`, `summarizeEvidence()` |
| `AdaptiveEngine` | Difficulty adjustment, focus key selection, mastery gates, prerequisite DAG unlocks & spaced review | Pure stateless module | `computeAdaptiveProfile()`, `selectPracticeFocus()`, `updateKeyEvidence()`, `eligibleUnlocks()` |
| `CourseService` & `CourseProgress` | Catalog browsing, versioned enrollments, lesson alphabet resolution & objective completion | `courseRepository`, `database` | `catalog()`, `enroll()`, `ownedPath()`, `evaluateCourseSessionEffect()` |
| `GamificationService` | Deduplicated XP ledger, level progression, timezone-aware streaks, daily goal & badges | `database`, `now` | `applySessionRewards()`, `getGamificationSummary()` |
| `GoogleOAuthClient` & `MailerService` | OIDC PKCE + RS256 JWKS verification; Nodemailer TLS SMTP transport & XSS-safe email templates | `GOOGLE_*`, `SMTP_*`, `MAIL_FROM` | `buildAuthUrl()`, `verifyIdToken()`, `createMailer()`, `verificationEmail()` |

---

## 4. Data design

### 4.1 Data storage approach

TypeFlow uses **PostgreSQL 16** (Neon Serverless PostgreSQL in production, Docker PostgreSQL locally) accessed through **Prisma 7** (`@prisma/adapter-pg`) with strictly additive SQL migrations under `server/prisma/migrations/`. PostgreSQL provides ACID transactions, row-level locking (`SELECT ... FOR UPDATE` on `User`), relational foreign-key enforcement (`CASCADE`, `RESTRICT`, `SET NULL`), composite/unique idempotency keys, and `JSONB` snapshots for immutable policies and course versions.

### 4.2 Entity-relationship diagram and table mapping

Full Mermaid ERDs are in [`docs/diagrams.md`](diagrams.md#5-entity-relationship-diagrams-22-active-postgresql-tables), and the consolidated physical ERD is Figure 6 in [`docs/TypeFlow-SDD-v2.pdf`](TypeFlow-SDD-v2.pdf).

| Domain group | Mapped PostgreSQL tables (22 core active) | Key integrity & concurrency rules |
| --- | --- | --- |
| **Identity & Auth (4)** | `User`, `AuthSession`, `EmailToken`, `AdminAuditLog` | Unique `email`, `pendingEmail`, `googleId`, `username`; nullable `passwordHash` for OAuth users; `AuthSession`/`EmailToken` `CASCADE`; `AdminAuditLog.adminId` `SET NULL` |
| **Sessions & Mastery (5)** | `KeyGroup`, `KeyStat`, `SettingVersion`, `TypingSession`, `KeystrokeLog` | Composite PK `(userId, key)`; `TypingSession.settingsId` `RESTRICT` (immutable policy); 1:0..1 `KeystrokeLog` `CASCADE` with `expiresAt` index; `payloadHash` idempotency |
| **Gamification (4)** | `DailyActivity`, `Badge`, `UserBadge`, `XpEvent` | Composite PK `(userId, localDate)` & `(userId, badgeId)`; unique `(userId, eventKey)` deduplicates XP ledger events |
| **Courses & Content (6)** | `Course`, `CourseVersion`, `CourseEnrollment`, `Theme`, `Word`, `BlockedWord` | Unique `(courseId, versionLabel)` & `(userId, courseVersionId)`; published `CourseVersion` is immutable (`RESTRICT`); enrollment `CASCADE` on user delete |
| **Generation & Jobs (3)** | `PracticeText`, `GenerationAttempt`, `JobRun` | Unique `cacheKey` versioned by spec/content/settings; correlation IDs without FKs for durable diagnostics; `JobRun` leases for scheduled cron maintenance |

> **Schema note (23rd Prisma model):** [`server/prisma/schema.prisma`](../server/prisma/schema.prisma) also defines `GameScore` (`SYS-66`, Decision 0014) for signed-in arcade/contest scores kept strictly separate from adaptive `KeyStat` mastery, bringing the total Prisma model count to 23 (22 core runtime tables + `GameScore`).

---

## 5. User interface design

TypeFlow's frontend is built with **React 19** and **Tailwind CSS** using a single token stylesheet (`client/src/index.css`) with Light/Dark themes and English/Arabic (LTR/RTL) localization, while keeping English typing passages and QWERTY keyboard geometry strictly LTR. Design tokens and layout rules are specified in [`DESIGN.md`](../DESIGN.md), and live screenshots (Figures 7a–7e) are included in [`docs/TypeFlow-SDD-v2.pdf`](TypeFlow-SDD-v2.pdf):

- **Landing (`/`)**: Hero with Guest Practice CTA, EN/AR language toggle, and Light/Dark theme switcher.
- **Authentication (`/login`, `/register`)**: Split modal with local credentials, Google OAuth 2.0 sign-in, expanded registration fields (experience level, target WPM, daily goal), and verification guidance.
- **Student Dashboard (`/dashboard`)**: Server-computed next-step recommendation, daily goal progress, XP/level, streak, and recent sessions.
- **Active Typing Session (`/practice`, `/typing`)**: Live provisional WPM/accuracy, accessibility toggles (Large text, Hand guide, Reduced pressure), and interactive QWERTY finger guide.
- **Unified Progress & Admin (`/progress`, `/courses`, `/admin`)**: Combined Practice + Course progress with QWERTY heat map, versioned course library, and live Admin Users/Courses/Audit management.

---

## 6. Testing design

TypeFlow uses a multi-layered automated test suite: **293 passing unit tests** across 45 auto-discovered files (`npm test`), **14 guarded PostgreSQL integration test files** (`npm run test:integration`), reviewed content-bundle validation (`npm run content:validate`), and **19 Playwright E2E browser specs** (`client/tests/e2e/`, including WCAG 2.2 AA `axe-core` checks in Light/Dark and EN/AR).

### 6.1 Representative unit test cases

| Test ID | Class / function | Scenario | Input / setup | Expected result | Status |
| --- | --- | --- | --- | --- | --- |
| **UT-01** | `AuthService.register` | Expanded registration validation & role stripping | Valid registration payload + injected `role: 'ADMIN'` | Persists `STUDENT` role, strips unknown fields, rejects duplicate username with `409 USERNAME_TAKEN` | PASS |
| **UT-02** | `AuthService.loginWithGoogle` | Pre-account-takeover guard on unverified local account | Verified Google OIDC profile matching existing unverified local email | Rejects linking with `409 EMAIL_UNVERIFIED_CONFLICT`; links only verified accounts | PASS |
| **UT-03** | `createMailer` / `verificationEmail` | TLS SMTP transport & HTML XSS escaping | Remote port 587/465 config; user name containing `<script>` | Enforces TLS/STARTTLS; escapes HTML entities in email template; delivers over loopback SMTP | PASS |
| **UT-04** | `GenerationService.isLlmPermittedForSpec` | LLM restriction strictly to standalone `practice` & `review` | Specs for `lesson`, course-bound `practice`, standalone `practice`, and `review` | Zero LLM calls and zero LLM-cache reuse for courses/lessons; LLM permitted only in standalone `practice`/`review` | PASS |
| **UT-05** | `ScoringEngine.scoreSession` | Fixed perfect, corrected, and remaining-error metrics | Canonical insert/backspace events with known timestamps and pauses | Exact Gross WPM, Net WPM, Raw Accuracy, Final Accuracy; rejects client-supplied scores | PASS |
| **UT-06** | `ScoringEngine.validateLog` | Retired `timed` mode & invalid event stream rejection | Non-monotonic timestamps, tampered sequence, or retired `mode: 'timed'` | Throws `ReplayValidationError` mapped to `422 INVALID_SUBMISSION` | PASS |
| **UT-07** | `AdaptiveEngine.eligibleUnlocks` | Prerequisite DAG unlocking & raw accuracy gate | `KeyStat` rows with accuracy below vs. above 95% threshold and prerequisite states | Unlocks successor key group only when prerequisite group keys meet accuracy & latency gates | PASS |
| **UT-08** | `spacedReview.assessKeyReview` | Spaced-review stage progression & failure reset | Due mastered keys passing (`>= 97%` raw accuracy) vs. failing review | Pass advances `1/3/7/14/30`-day schedule; fail resets key to `in_progress` without relocking groups | PASS |
| **UT-09** | `SessionService.submit` | Idempotent retry & conflicting payload rejection | Repeat submit with identical vs. altered event log on completed session | Identical SHA-256 hash returns saved result without extra XP; mismatched hash returns `409 SESSION_CONFLICT` | PASS |
| **UT-10** | `CourseProgress.evaluateCourseSessionEffect` | Versioned course lesson completion & course finish | Owned enrollment bound to published `CourseVersion` passing final lesson | Appends lesson ID to `completedLessonIds` and transitions enrollment to `completed` | PASS |
| **UT-11** | `progressResponseSchema` / `GET /progress` | Unified Practice + Course progress contract | Combined payload of completed sessions, shared `KeyStat` array, and `enrollments` | Validates unified DTO and rejects missing or malformed enrollment summaries | PASS |
| **UT-12** | `guestPassages` & `design-parity.test.js` | Guest Practice passages & EN/AR + Design token parity | Guest passage lookup + full comparison of `en.json`/`ar.json` and CSS tokens | Curated English QWERTY passages resolve safely with zero API writes; 100% EN/AR key parity | PASS |

### 6.2 Test traceability matrix

| Test ID | SRS requirement ID(s) | Automated test file |
| --- | --- | --- |
| **UT-01** | `SYS-1`, `SYS-2`, `SYS-65` | `server/tests/unit/auth-registration.test.js` |
| **UT-02** | `SYS-3`, `SYS-4`, `SYS-65` | `server/tests/unit/google-oauth.test.js` |
| **UT-03** | `SYS-2`, `SYS-5`, `SYS-6` | `server/tests/unit/mailer.test.js` |
| **UT-04** | `SYS-26`, `SYS-27`, `SYS-63` | `server/tests/unit/llm-mode-restriction.test.js` |
| **UT-05** | `SYS-29`, `SYS-30`, `SYS-31` | `server/tests/unit/scoring.test.js` |
| **UT-06** | `SYS-31`, `SYS-32`, Decision 0014 | `server/tests/unit/scoring.test.js` |
| **UT-07** | `SYS-22`, `SYS-23`, `SYS-24` | `server/tests/unit/adaptive.test.js` |
| **UT-08** | `SYS-25`, `SYS-33` | `server/tests/unit/review.test.js` |
| **UT-09** | `SYS-34`, `SYS-35`, `SYS-37` | `server/tests/unit/migrated-logic.test.js` |
| **UT-10** | `SYS-57`, `SYS-59`, `SYS-60`, `SYS-64` | `server/tests/unit/course-progress.test.js` |
| **UT-11** | `SYS-38`, `SYS-68` | `server/tests/unit/progress-contracts.test.js` |
| **UT-12** | `SYS-53–SYS-56`, `SYS-67`, `SYS-69` | `client/tests/unit/guest-mode.test.js`, `client/tests/unit/design-parity.test.js` |
