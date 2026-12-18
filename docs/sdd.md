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

All vector diagrams (System Context, Use Case, Swimlane Activity, Sequence, Layered Class, and 22-table active ERD) are rendered in [`docs/TypeFlow-SDD-v2.pdf`](TypeFlow-SDD-v2.pdf) and maintained in Mermaid source form in [`docs/diagrams.md`](diagrams.md).

### Use case summary
- **UC-01** Register, Verify & Log In (Guest — `SYS-1–8, SYS-65`)
- **UC-02** Browse Public Pages & Try Guest Practice (Guest — `SYS-67, SYS-69`)
- **UC-03** Take or Skip Placement Assessment (Student — `SYS-19–21, SYS-58`)
- **UC-04** Enroll & Complete Deterministic Course Lessons (Student — `SYS-57–64`)
- **UC-05** Run Adaptive Practice & Spaced Review (Student — `SYS-22–35, SYS-63`)
- **UC-06** View Unified Progress, Key Map, XP & Badges (Student — `SYS-37–38, SYS-68`)
- **UC-07** Manage Profile, Theme & Locale Preferences (Student — `SYS-9–12, SYS-53–56`)
- **UC-08** Manage Users, Roles & Session Revocation (Admin — `SYS-41–43`)
- **UC-09** Author, Preview & Publish Course Versions (Admin — `SYS-57–62`)
- **UC-10** Review Audit Logs (Admin — `SYS-44–46`)

---

## 4. Data design

TypeFlow uses **PostgreSQL 16** (Neon Serverless in production) with **Prisma 7** (`@prisma/adapter-pg`) and **22 active normalized tables** backing the deployed application (retiring `ForumThread`, `ForumPost`, `ForumReport`, and `Certificate`; extending `User` with `googleId`, `authProvider`, nullable `passwordHash`, `username`, and `experienceLevel`).

---

## 5. User interface design

Live rendered screenshots of the Landing Page (`/`), Login with Google OAuth (`/login`), Expanded Registration (`/register`), Authenticated Student Dashboard (`/dashboard`), and Adaptive/Guest Typing Session (`/practice`) are embedded in Section 5 of [`docs/TypeFlow-SDD-v2.pdf`](TypeFlow-SDD-v2.pdf).

---

## 6. Testing design

All **293 unit tests** across 45 test files (`npm test`) pass alongside ESLint (`npm run lint`), content-bundle validation (`npm run content:validate`), guarded PostgreSQL integration tests (`npm run test:integration`), and Playwright E2E browser suites. See Section 6 of [`docs/TypeFlow-SDD-v2.pdf`](TypeFlow-SDD-v2.pdf) for the full `UT-01` – `UT-12` unit test case table and SRS traceability matrix.