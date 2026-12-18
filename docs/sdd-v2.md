## SOFTWARE DESIGN DOCUMENT · MISR INTERNATIONAL UNIVERSITY
## SOFTWARE DESIGN DOCUMENT
TypeFlow
Adaptive English Touch-Typing Learning Platform — Complete System Design
## (v2.0)
## Fall 2026
## 22
Active PostgreSQL Tables
## 4 + Guest
## Server Modes + Guest Practice
## 293
## Passing Automated Unit Tests
Prepared by
## Shahd Waleed Samy · Mahmoud Sayed · Giovanni Emil
## Jonathan Amir · Merna Husam
Institution: Misr International UniversityDocument Version: 2.0 (v2 Production Baseline)
Primary Sources: SRS v1.5 (Decision 0014), Architecture v1.4,
## Prisma Schema
## Date: 18 December 2026
Tech Stack: React 19, Tailwind CSS, Express, Node.js 24,
PostgreSQL (Neon), Prisma 7
Deployment: Vercel (Client + API) · Neon PostgreSQL · Gmail
SMTP · Google OAuth 2.0
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026


Table of Contents
Project plan and task distributionFront Matter
- IntroductionSection 1
1.1 Purpose · 1.2 Project overview · 1.3 Scope · 1.4 Definitions and abbreviations1.1 – 1.4
- Design patternsSection 2
- System modeling and design viewpointsSection 3
3.1 System context diagram (Figure 1)3.1
3.2 Use case diagram & use case table (Figure 2)3.2
3.3 Key use case description (UC-05)3.3
3.4 Activity diagram — Prepare & Issue Typing Assignment (Figure 3)3.4
3.5 Sequence diagram — Submit Session & Persist Official Result (Figure 4)3.5
3.6 Class diagram & class responsibility mapping (Figure 5)3.6
- Data designSection 4
4.1 Data storage approach4.1
4.2 Entity relationship diagram — 22 Active PostgreSQL Tables (Figure 6) & Mapping Summary4.2
- User interface design (Figure 7)Section 5
- Testing designSection 6
6.1 Unit test cases (UT-01 – UT-12) · 6.2 Test traceability matrix6.1 – 6.2
Authority & Alignment (v2.0 — 18 December 2026): This SDD reflects the live deployed v2 application following Decision 0014 and SRS
v1.5. Compared to the v1.0 baseline, Community Forum (SYS-39–40), Timed Tests (SYS-36), and Certificates were retired; Google OAuth
2.0 + OIDC PKCE (SYS-65), expanded registration, Gmail SMTP verification, Guest Practice (SYS-67), unified Practice + Course progress
(SYS-68), and LLM restriction strictly to standalone practice & review (SYS-63) were incorporated.
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026


Project plan and task distribution
Development milestones
Phase / milestoneMain activitiesDeliverablePlanned startPlanned finish
- DesignFinalize SRS v1.5, UML/ERD diagrams, 22-
table active schema, API contracts, and UI
design tokens
Design baseline (SRS, SDD,
## ERD)
## 01 Oct 202620 Oct 2026
- SetupMonorepo workspaces (client/, server/,
packages/shared/), Docker PostgreSQL,
Prisma 7, CI
Working skeleton & CI
pipeline
## 21 Oct 202605 Nov 2026
- ImplementationAuth (local + Google OAuth 2.0), pure replay
scoring, adaptive engine, LLM + fallback,
courses, gamification
Core backend & frontend
modules
## 06 Nov 202604 Dec 2026
- IntegrationWire React SPA to Express REST API, unified
/progress, Guest Practice, live Admin
Courses/Users/Audit
Integrated full-stack
application
## 05 Dec 202614 Dec 2026
## 5. Testing /
refactoring
293 unit tests, PostgreSQL integration tests,
Playwright E2E, v2 scope cleanup (retire
Forum/Timed)
Verified v2 release candidate15 Dec 202617 Dec 2026
- DeliveryNeon PostgreSQL + Vercel deployment, Gmail
SMTP & Google OAuth smoke tests, final SDD
& demo
Final production release18 Dec 202618 Dec 2026
Task distribution
Task / featureResponsible studentEstimated effortStatus
Backend architecture, Prisma PostgreSQL schema, Auth
(JWT/CSRF, Google OAuth 2.0, Gmail SMTP), Session
lifecycle & Neon/Vercel deployment
Shahd Waleed Samy65 hrsCompleted
Course authoring & lesson editor, curated course content
seeding, Admin Courses/Users cleanup, and course
validation
Mahmoud Sayed50 hrsCompleted
React SPA screens (Dashboard, Typing UI, QWERTY Finger
Guide, Progress, Achievements), EN/AR localization &
Light/Dark tokens
Giovanni Emil50 hrsCompleted
Pure scoring/replay engine, adaptive mastery & spaced
review rules, LLM practice/review pipeline & deterministic
fallback
Jonathan Amir45 hrsCompleted
Shared Zod DTO contracts, Guest Mode Practice, Public
Pages (About, Privacy/How It Works), unit & E2E verification
Merna Husam40 hrsCompleted
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 3 of 19

## 1. Introduction
## 1.1 Purpose
This Software Design Document (SDD) specifies the software architecture, design patterns, behavioural and structural models,
physical relational database design, user interface screens, and unit testing design of the TypeFlow platform. It serves as the
authoritative engineering blueprint guiding implementation, integration, verification, and academic evaluation against SRS v1.5.
1.2 Project overview
TypeFlow is a full-stack adaptive English touch-typing learning platform built with a React 19 single-page frontend (Tailwind CSS,
EN/AR bilingual RTL/LTR support, Light/Dark themes), an Express/Node.js 24 REST API, a shared Zod contract and formula package
(@typeflow/shared), and a PostgreSQL 16 database hosted on Neon and managed via Prisma 7.
Learners practise on physical English QWERTY keyboards while the browser captures canonical keystroke events and displays
provisional live feedback. Upon completion, the server authoritatively replays every event against the stored assignment, computes
official Gross/Net WPM and Raw/Final Accuracy, updates per-key mastery and spaced-review schedules, awards deduplicated
XP/streaks/badges, and updates versioned course progress inside a single atomic row-locked database transaction. Text generation
uses a bounded Cache → External LLM → Deterministic Fallback pipeline strictly in standalone practice and review modes, while
courses serve validated authored/deterministic lessons with zero LLM calls.
## 1.3 Scope
In scope: Local email/password authentication with expanded registration and Gmail SMTP verification; Google OAuth 2.0 + OIDC
PKCE sign-in; optional placement assessment; deterministic/authored versioned courses; adaptive practice and spaced memory
review (with LLM + cache + deterministic fallback); Guest Practice without an account; unified Practice + Course progress and
QWERTY key heat map; gamification (XP, levels, daily goals, streaks, badges); public informational pages (/about, /privacy); live
Admin tools (Users, Courses authoring/publishing, Audit Logs); Light/Dark and English/Arabic UI.
Out of scope: Mobile/touch typing, non-QWERTY layouts, typing languages other than English, Community Forum (SYS-39–40,
retired), Timed Tests (SYS-36, retired), Certificates (removed), payments, multiplayer, and native mobile apps.
1.4 Definitions and abbreviations
TermMeaning
SRS / SDDSoftware Requirements Specification (v1.5) / Software Design Document (v2.0)
MVC / LayeredSeparation of presentation (React views), HTTP controllers/routes, application services, pure domain modules, and
repositories
CRUDCreate, Read, Update, Delete database operations
WPM (Gross / Net)Words Per Minute: Gross = (buffer length / 5) / active minutes; Net = Gross minus uncorrected errors per minute
(floored at 0)
Raw / Final AccuracyRaw = correct insert events / all insert events (gates progression); Final = correct characters remaining / buffer
length
OIDC / PKCEOpenID Connect with Proof Key for Code Exchange (used for Google OAuth 2.0 with RS256 JWKS verification)
CSRF / HttpOnly JWTCross-Site Request Forgery token paired with HttpOnly, Secure, SameSite cookie session backed by revocable
AuthSession
DTO / DAGData Transfer Object (validated via Zod) / Directed Acyclic Graph (used for prerequisite key-group unlocking)
TypeFlow — Soft- Design patterns
The table below documents the GoF design patterns implemented in TypeFlow, classified by intent (Creational, Structural, and
Behavioral) with their participating modules and engineering justification.
Pattern (Category)Where it is usedProblem addressedJustification
## Factory Method
(Creational)
createApp, createAuthService,
createSessionService,
createMailer
Direct construction with hard-
coded DB, clock, randomness, or
SMTP dependencies prevents
isolation and testing
Centralizes object creation and
dependency injection (database,
now(), random(), sendMail) for
deterministic unit tests and clean
wiring
## Singleton
(Creational)
server/src/db/prisma.js (shared
PrismaClient),
server/src/utils/logger.js
Opening multiple database
pools or logger instances
exhausts PostgreSQL
connections under load
Guarantees a single shared Prisma
connection pool and consistent
structured logging across the Express
runtime
## Builder
(Creational)
SpecBuilder.buildSpec()
(adaptive/buildSpec.js)
Constructing a
GenerationSpec requires
assembling allowed keys, focus
pairs, length window, difficulty,
and relaxations
Builds complex validated
GenerationSpec objects step-by-
step and fails closed if constraints are
infeasible
## Adapter
(Structural)
GoogleOAuthClient, LlmClient,
createMailer
## (server/src/integrations/*)
External Google OIDC,
OpenAI/Gemini LLM, and
Nodemailer SMTP APIs expose
incompatible interfaces
Adapts each third-party service behind
a clean internal interface so domain
and application services stay provider-
independent
## Strategy
(Behavioral)
GenerationService.generateForSpec
(Cache / LLM / Fallback) &
modeRules.js
Different typing modes and LLM
availability states require
interchangeable text-generation
and scoring policies
Encapsulates each generation and
mode-rule strategy;
isLlmPermittedForSpec() cleanly
restricts LLM to standalone practice &
review
## Observer
(Behavioral)
React Context & TanStack Query
(AuthContext, ThemeContext,
useDashboard, useProgress)
Multiple UI components (header,
sidebar, dashboard, typing
screen) must react immediately
to auth, theme, or progress
updates
Subscribers automatically re-render
when shared state or server query
caches change without tight
component coupling
## Command
(Behavioral ·
## Idempotent)
SessionService.submit
(payloadHash) & XpEvent.eventKey
Network retries or double-clicks
can duplicate XP, streaks, or
lesson completions
SHA-256 payloadHash returns the
saved result on identical retries (409
on mismatch); unique (userId,
eventKey) deduplicates XP
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 5 of 19

ware Design Document (SDD v2.0)Misr International University · Fall 2026

- System modeling and design viewpoints
All diagrams below model the same v2 TypeFlow system with consistent actor, use-case, service, operation, and physical table names.
3.1 System context diagram
The context diagram defines TypeFlow (Process 0.0) as a single system boundary interacting with three human actors (Guest,
Student, Admin) and three external integration services (Google OAuth 2.0, External LLM API restricted to practice/review, and SMTP
## Email Service).
Figure 1. System context diagram
## 0.0
TypeFlow
## Adaptive Typing
## Learning Platform
v2 (React + Express + Prisma)
## Guest
(Unauthenticated Visitor)
## Student
(Authenticated Learner)
## Admin
(Platform Manager)
Google OAuth 2.0
## (OIDC + PKCE + JWKS)
External LLM API
(Practice & Review Only)
SMTP Email Service
(Gmail SMTP / Mailpit)
## Register, Login, Password Reset,
## Guest Practice Input
## Public Pages, Course Catalog,
## Local Guest Metrics
Mode/Course Select, Keystroke
## Events, Profile & Prefs
Validated Passages, Official WPM,
Unified Progress, XP & Badges
## User Actions, Course Authoring,
## Publish / Archive Versions
## Audit Logs, User Summaries,
## Validation & Analytics
PKCE Auth Request & Token Exchange
Signed RS256 ID Token
(googleId, verified email)
Bounded GenerationSpec Prompt
(Practice & Review Only)
## Candidate Practice Text
(Validated Before Serving)
## Verification, Password Reset &
Email-Change Token Emails
SMTP Delivery Ack (Outside DB TX)
External network calls (Google OAuth, LLM API, and SMTP Email) always execute outside PostgreSQL row-lock transactions.
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 6 of 19




