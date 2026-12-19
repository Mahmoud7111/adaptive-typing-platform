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

3.2 Use case diagram
TypeFlow defines two persisted roles (Student and Admin) plus unauthenticated Guest visitors. Student inherits public capabilities
from Guest and adds authenticated learning sessions, unified progress, and account management.
Figure 2. Use case diagram
TypeFlow Adaptive Typing Learning Platform (v2)
## Guest
## Student
Google OAuth
SMTP Email
## LLM API
## Admin
UC-01: Register, Verify Email
& Log In (Local or Google OAuth)
UC-02: Browse Public Pages
## & Try Guest Practice
UC-03: Take or Skip
## Placement Assessment
UC-04: Enroll in Courses &
## Complete Deterministic Lessons
UC-05: Run Adaptive Practice
## & Spaced Memory Review
UC-06: View Unified Progress,
Key Map, XP & Badges
UC-07: Manage Profile,
Theme (Light/Dark) & Locale (EN/AR)
## Enforce Cookie Session
& CSRF Protection
## Validate & Generate Text
(LLM Only in Practice/Review)
## Replay Events & Commit
Official Metrics / XP
UC-08: Manage Users,
## Roles & Session Revocation
UC-09: Author, Preview &
## Publish Course Versions
UC-10: Review Audit Logs
## «include»
## «include»
## «include»
Aligned with SRS v1.5 (Decision 0014): Community Forum, Timed Tests, and Certificates are retired; Guest Practice and Google OAuth 2.0 are active.
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 7 of 19

Use case summary table
Use case ID / namePrimary actorGoal
Related SRS
requirement(s)
UC-01 Register, Verify & Log
## In
GuestCreate local account with SMTP verification or sign in via
Google OAuth 2.0 PKCE
## SYS-1 – SYS-8, SYS-65
UC-02 Browse Public Pages
## & Guest Practice
GuestView Landing, About, Privacy/How It Works, Course
Catalog, and run local Guest Practice
## SYS-67, SYS-69
UC-03 Take or Skip
## Placement
StudentAssess baseline A–Z typing proficiency or skip to home-row
starter groups
## SYS-19 – SYS-21, SYS-58
UC-04 Enroll & Complete
## Course Lessons
StudentEnroll in published versioned courses and complete
deterministic/authored lessons
## SYS-57 – SYS-64
UC-05 Adaptive Practice &
## Spaced Review
StudentPractise weak keys/pairs or due mastered keys with
validated LLM/cache/fallback text
## SYS-22 – SYS-35, SYS-63
UC-06 View Unified Progress
## & Rewards
StudentInspect combined Practice + Course progress, QWERTY
heat map, XP, streaks, and badges
## SYS-37 – SYS-38, SYS-68
UC-07 Manage Profile &
## Preferences
StudentUpdate name, username, goals, Light/Dark theme, EN/AR
locale, password, or delete account
## SYS-9 – SYS-12, SYS-53–
## 56
UC-08 Manage Users &
## Sessions
AdminSearch users, create admins, deactivate accounts
(protecting last admin), and revoke sessions
## SYS-41 – SYS-43
UC-09 Author & Publish
## Courses
AdminCreate draft course versions, author lessons/texts, validate,
preview, publish, and archive
## SYS-57 – SYS-62
UC-10 Review Audit LogsAdminInspect chronological AdminAuditLog entries for
accountability and security review
## SYS-44 – SYS-46
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 8 of 19

3.3 Key use case description
FieldDescription
ID and nameUC-05: Complete an Adaptive Typing Session & Commit Official Result
Primary actor(s)Student (Primary); External LLM API (Secondary, strictly for standalone practice/review)
PreconditionsStudent is authenticated with an active, verified account (valid HttpOnly JWT cookie + CSRF token) and uses
a desktop viewport (≥ 1024 px) with a physical English QWERTY keyboard. Active SettingVersion and
valid ContentBundle exist.
TriggerStudent selects a learning mode (practice, review, lesson, or placement) and clicks Start, then
types the assigned passage to completion.
Main success flow1. Browser sends POST /api/v1/sessions with cookie and CSRF token.
- Server validates auth/role/schema, loads active settings and validated content, locks the User row briefly
to read KeyStat and course context, and builds a feasible GenerationSpec.
- For standalone practice/review, GenerationService resolves text via Cache → Bounded LLM →
Deterministic Fallback; for courses (lesson), it validates authored/deterministic text with zero LLM calls.
- Server persists TypingSession (status = 'created') with captured rules and returns 201
## Created.
- Browser renders passage and QWERTY finger guide, records monotonic keystroke events, and displays
provisional metrics.
- On completion, browser sends POST /api/v1/sessions/:id/submit with canonical events and
finishTimeMs.
- Server hashes payload (SHA-256), begins an atomic PostgreSQL transaction with SELECT ... FOR
UPDATE on User, replays events via ScoringEngine, updates KeyStat mastery/unlocks, applies
deduplicated XP/streaks/badges, updates CourseEnrollment if bound, saves TypingSession +
KeystrokeLog, commits, and returns 200 OK Official Result DTO.
Alternative / exception flows• Identical retry: Submitted payloadHash matches completed session → return saved Official Result
without duplicating XP.
- Conflicting retry: Different payloadHash for completed session → rollback and return 409
## SESSION_CONFLICT.
- Invalid/tampered log: Replay or speed/active-time policy fails → rollback and return 422
## INVALID_SUBMISSION.
- LLM timeout/unavailable: Generation falls back automatically to validated deterministic text.
- Unmet mode guard: No due reviews (409 NO_REVIEWS_DUE), placement already completed (409
PLACEMENT_UNAVAILABLE), or unmet course prerequisites (409 PREREQUISITES_UNMET).
PostconditionsOfficial metrics, per-key mastery/review updates, deduplicated XP/badge records, and course lesson
completion are persisted atomically; raw keystroke log is scheduled for retention expiry.
Related SRS requirementsSYS-19 – SYS-35, SYS-37 – SYS-38, SYS-57 – SYS-64, SYS-68
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 9 of 19

3.4 Activity diagram
Figure 3 models the end-to-end assignment preparation workflow across four swimlanes, explicitly highlighting the v2
isLlmPermittedForSpec() gate (SYS-63) that restricts LLM generation to standalone practice and review while keeping courses
deterministic.
Figure 3. Activity diagram — Prepare and Issue a Typing Assignment
Browser (React UI)Express APISession & Adaptive ServiceGeneration Service (v2)
Student selects mode
(placement / lesson / practice / review)
POST /api/v1/sessions
(HttpOnly cookie + CSRF token)
Verify JWT cookie, role
STUDENT, CSRF & Zod
Valid auth
& schema?
## No
## Return 401 / 403 / 400
## Yes
Load active SettingVersion &
validate ContentBundle (503 if invalid)
Lock User row, ensure KeyStats,
verify mode guards & course prereqs
Select focus keys & build
feasible GenerationSpec
Placement or
authored lesson?
## Yes
Validate fixed / authored text
(zero LLM calls)
## Generated
isLlmPermittedForSpec?
(standalone practice/review)
## Yes
Lookup PracticeText cache
& revalidate compatibility
[Cache miss] Bounded LLM call
+ validateExerciseText()
No (courses: 0 LLM)
timeout / invalid
Deterministic curated / drill
fallback + revalidate
Persist TypingSession + rules
& attach GenerationAttempts
## Return 201 Created
Assignment DTO
Render passage, rules &
QWERTY finger guide
Invalid content bundles fail closed with 503 CONTENT_NOT_READY; locked characters are never introduced silently.
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 10 of 19

3.5 Sequence diagram
Figure 4 illustrates the authoritative server submission sequence. Client-computed metrics are never trusted: the server canonicalizes
and SHA-256 hashes the event log, replays keystrokes against the stored passage, and commits all learning, reward, and course
updates inside one atomic user-locked transaction.
Figure 4. Sequence diagram — Submit Session and Persist Official Result
StudentReact UIExpress APISessionServiceScoringEngineAdaptive/Stats
## Gamification
## & Courses
PostgreSQL
(Prisma)
- Complete passage
- POST /sessions/:id/submit
- Auth + CSRF + submit()
- Canonicalize & SHA-256 payloadHash
txAtomic Row-Locked Transaction (Rollback on 404 / 409 / 422 / DB Error)
- BEGIN & SELECT User FOR UPDATE; read owned TypingSession
- Live session row (or 404 / idempotent saved result on matching hash / 409)
- scoreSession()
- Official metrics + keyStats (or 422)
- updateKeyProgress(tx, keyStats, rules)
- Update KeyStat mastery, unlocks & review schedule
optMode earns rewards (lesson / practice / review) & optional course enrollment bound
- applySessionRewards() & evaluateCourseSessionEffect()
- XP/Badges/Course
- UPDATE TypingSession (result, payloadHash) & INSERT KeystrokeLog
- COMMIT OK (or ROLLBACK on any error)
- Official Result DTO
- 200 OK { metrics, rewards }
## 17. Show Official Result
Any replay error, policy rejection, or database failure rolls back the entire transaction so the client can retry safely.
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 11 of 19

3.6 Class diagram
TypeFlow follows a five-layer modular architecture composed via ES module factories and dependency injection. Stereotypes denote
module roles: «module» (pure exported functions), «service» (factory-constructed application service), «repository» (Prisma data
access), and «integration» (external OAuth, SMTP, and LLM adapters).
Figure 5. Design class diagram
- HTTP & Security Middleware Layer
## «module»
ExpressApp / ApiRouter
+createApp(deps)
+createRoutes(deps) // /api/v1/*
## «module»
AuthMiddleware
+createAuthMiddleware(deps)
+requireRole(role) / +csrf(config)
## «module»
Validation & RateLimit
+parse(zodSchema, payload)
+authLimiter / +sessionLimiter
## 1uses
## 2. Application Services Layer
## «service»
AuthService
## +register(expanded)
## +verify(token)
+login(email, pass)
+loginWithGoogle(oidc)
+logout / reset()
## «service»
SessionService
+start(user, input)
+submit(uid, sid, in)
+abandon(uid, sid)
+history / get()
-allowLlmForMode()
## «service»
GenerationService
+isLlmPermittedForSpec()
+generateForSpec(spec)
+attachSessionAttempts()
-recordAttempt(entry)
## «service»
CourseService
## +catalog(filters)
+detail(idOrSlug)
+myEnrollments(uid)
+enroll(uid, id)
+ownedPath(uid, eid)
## «service»
## Admin & Gamification
+applySessionRewards()
+getGamificationSum()
+listUsers / revoke()
+listAuditLogs()
1..* routes
## 1
- Pure Domain Core (Deterministic, Explicit Time & Randomness)
## «module»
ScoringEngine
+scoreSession(input)
+validateLog(text, events)
+replay(text, events, rules)
+summarizeEvidence(obs)
## «module»
AdaptiveEngine & Stats
+computeAdaptiveProfile()
+selectPracticeFocus()
+updateKeyEvidence()
+eligibleUnlocks(groups)
## «module»
SpecBuilder & Validator
+buildSpec(constraints)
+assessFeasibility()
+generateFallback(spec)
+validateExerciseText()
## «module»
CourseProgress
+evaluateCourseSession()
+resolveLessonAlphabet()
+evaluateObjective()
+isCourseCompleted()
replaysadaptsvalidatesevaluates
## 4. Infrastructure, Repositories & External Integrations
## «repository»
PrismaClient
## +$transaction(cb)
+$queryRaw(FOR UPDATE)
+user / typingSession / ...
## «repository»
CourseRepository
+listPublished()
+findOwnedEnrollment()
+updateProgress()
## «repository»
GenerationCache
+buildCacheKey(spec)
+lookupValid(spec)
+store(PracticeText)
## «integration»
GoogleOAuthClient
+buildAuthUrl(pkce)
+exchangeCode()
+verifyIdToken(jwks)
## «integration»
Mailer & LlmClient
+createMailer(smtp)
+verificationEmail()
## +llm.generate(budget)
persists (1)OIDC adapterSMTP / LLM
## 5. Shared Contracts (@typeflow/shared — Zod Schemas & Metric Formulas)
registerSchema · publicUserSchema · sessionModeSchema (4 modes) · progressResponseSchema (unified) · calculateMetrics()
Shared across React client and Express API so validation, error codes, and WPM/accuracy math stay consistent.
## «uses»«uses»
UML Legend: ◆──► Composition | ───► Association / Delegation (with multiplicity) | - - -► Dependency («uses»)
Reflects the live v2 backend under server/src/ and shared contracts under packages/shared/src/.
Class / ModuleResponsibilityKey attributes / stateKey operations
AuthServiceLocal registration, Gmail SMTP
verification, password reset, Google
OAuth 2.0 login & safe account linking
database, config,
sendMail, now
register(), verify(),
login(), loginWithGoogle(),
logout(), reset()
SessionServiceUnified lifecycle across all 4 server
modes; idempotent submit & atomic
commit
database,
generationService, now,
random
start(), submit(), abandon(),
history(), get()
GenerationServiceMode-gated text generation (LLM
strictly in standalone practice/review),
caching & attempt logging
client, textCache,
totalBudgetMs
isLlmPermittedForSpec(),
generateForSpec(),
attachSessionAttempts()
ScoringEnginePure keystroke validation, authoritative
event replay, WPM/accuracy & per-
key/pair evidence
Pure stateless modulescoreSession(),
validateLog(), replay(),
summarizeEvidence()
AdaptiveEngineDifficulty adjustment, focus key
selection, mastery gates, prerequisite
DAG unlocks & spaced review
Pure stateless modulecomputeAdaptiveProfile(),
selectPracticeFocus(),
updateKeyEvidence(),
eligibleUnlocks()
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 12 of 19

Class / ModuleResponsibilityKey attributes / stateKey operations
CourseService &
CourseProgress
Catalog browsing, versioned
enrollments, lesson alphabet resolution
& objective completion
courseRepository,
database
catalog(), enroll(),
ownedPath(),
evaluateCourseSessionEffect()
GamificationServiceDeduplicated XP ledger, level
progression, timezone-aware streaks,
daily goal & badges
database, nowapplySessionRewards(),
getGamificationSummary()
GoogleOAuthClient &
MailerService
OIDC PKCE + RS256 JWKS verification;
Nodemailer TLS SMTP transport & XSS-
safe email templates
## GOOGLE_*, SMTP_*,
## MAIL_FROM
buildAuthUrl(),
verifyIdToken(),
createMailer(),
verificationEmail()
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 13 of 19

- Data design
4.1 Data storage approach
TypeFlow uses PostgreSQL 16 (hosted on Neon Serverless PostgreSQL in production and Docker locally) accessed through Prisma
7 with the @prisma/adapter-pg driver adapter and strictly additive SQL migrations (server/prisma/migrations/). PostgreSQL was
selected for strong ACID transactional integrity, row-level locking (SELECT ... FOR UPDATE on User), relational foreign-key
enforcement (CASCADE, RESTRICT, SET NULL), unique composite keys for idempotency, and structured JSONB columns for
immutable policy/course snapshots.
The physical schema backing the deployed application comprises 22 active normalized tables across three domains: (A) Identity,
Sessions, Mastery & Gamification (13 tables); (B) Versioned Courses & Authored Content (6 tables); and (C) Generation Cache &
Background Jobs (3 tables).
4.2 Entity relationship diagram (ERD)
Figure 6. Entity relationship diagram (All 22 Active PostgreSQL Tables — v2)
## A. Identity, Typing Sessions, Adaptive Mastery & Gamification (13 Tables)
## 10..*owns
## 10..*receives
## 10..*accumulates
## 0..*records
## 1
## 0..*
earns
## 0..10..*
logs
## 10..*
starts
## 0..*
earns
## 1
## 0..*
awarded
## 1
## 0..*
governs
## 10..1
captures
prereq (0..1 : 0..*)
## 1
0..* enrolls
## AUTH_SESSION
PK id (uuid)
FK userId -> USER
expiresAt / revokedAt
## EMAIL_TOKEN
PK hash (string)
FK userId -> USER
purpose / expiresAt
## KEY_STAT
PK,FK userId -> USER
PK key (char)
status / accuracy / avgMs
reviewStage / nextReviewAt
## DAILY_ACTIVITY
PK,FK userId -> USER
PK localDate (string)
timezone / durationMs
## XP_EVENT
PK id (uuid)
FK userId -> USER
UK eventKey / type
amount / sessionId
## USER
PK id (uuid)
UK email / pendingEmail?
UK googleId? / username?
authProvider (local|google)
passwordHash? (nullable)
role (STUDENT|ADMIN)
isActive / emailVerifiedAt?
name / experienceLevel
timezone / uiLocale / theme
targetWpm / dailyGoalMin
placementDone
xp / level / streak
## ADMIN_AUDIT_LOG
PK id (uuid)
FK adminId? (SET NULL)
action / targetType / Id
details (json) / createdAt
## TYPING_SESSION
PK id (uuid)
FK userId / settingsId
mode (4) / source / status
grossWpm / netWpm / rawAcc
payloadHash / result (json)
## USER_BADGE
PK,FK userId -> USER
PK,FK badgeId -> BADGE
earnedAt (datetime)
## BADGE
PK id (int)
UK code / name
description?
## SETTING_VERSION
PK id (string)
values (json)
createdAt
## KEYSTROKE_LOG
PK,FK sessionId
events (json)
expiresAt
## KEY_GROUP
PK id (int)
name / keys
FK prerequisiteId?
## B. Versioned Courses & Authored Content (6 Tables)
## 11..*
has
## 10..*
snap
offers (1 : 0..*)
## 0..10..*
groups
## COURSE
PK id (uuid)
UK slug (string)
createdAt / updatedAt
## COURSE_VERSION
PK id (uuid)
FK,UK1 courseId
UK1 versionLabel / status
title / level / units (json)
publishedAt (immutable)
## COURSE_ENROLLMENT
PK id (uuid)
FK,UK1 userId / courseId
FK,UK1 courseVersionId
status / completedLessons
## THEME
PK id (int)
UK name / isActive
## WORD
PK id (int)
UK word / FK themeId?
## BLOCKED_WORD
PK word (string)
(standalone safety denylist)
## C. Generation Cache & Background Jobs (3 Tables)
## PRACTICE_TEXT
PK id (uuid)
UK cacheKey (string)
text / source / spec
content/settingsVersion
expiresAt
## GENERATION_ATTEMPT
PK id (uuid)
userId? / sessionId?
provider / model
outcome / durationMs
errorCode?
## JOB_RUN
PK jobName (string) | status / claimOwner / claimExpiresAt
nextRunAt / checkpoint (json) / consecutiveFailures
Note: Section C tables intentionally omit user/session FKs so cache & diagnostics outlive sessions.
Physical model of the 22 active runtime tables in server/prisma/schema.prisma (v2). Retired Forum and Certificate tables are removed; User
includes OAuth & expanded profile fields.
Domain GroupMapped PostgreSQL Tables (22 Total)Key Integrity & Concurrency Rules
Identity & Auth (4)User, AuthSession, EmailToken,
AdminAuditLog
Unique email, pendingEmail, googleId, username;
nullable passwordHash for OAuth users;
AuthSession/EmailToken CASCADE;
AdminAuditLog.adminId SET NULL
Sessions & Mastery (5)KeyGroup, KeyStat, SettingVersion,
TypingSession, KeystrokeLog
Composite PK (userId, key);
TypingSession.settingsId RESTRICT (immutable
policy); 1:0..1 KeystrokeLog CASCADE with expiresAt
index; payloadHash idempotency
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 14 of 19

Domain GroupMapped PostgreSQL Tables (22 Total)Key Integrity & Concurrency Rules
Gamification (4)DailyActivity, Badge, UserBadge,
XpEvent
Composite PK (userId, localDate) & (userId,
badgeId); unique (userId, eventKey) deduplicates XP
ledger events
Courses & Content (6)Course, CourseVersion, CourseEnrollment,
Theme, Word, BlockedWord
Unique (courseId, versionLabel) & (userId,
courseVersionId); published CourseVersion is
immutable (RESTRICT); enrollment CASCADE on user delete
Generation & Jobs (3)PracticeText, GenerationAttempt, JobRunUnique cacheKey versioned by spec/content/settings;
correlation IDs without FKs for durable diagnostics;
JobRun leases for scheduled cron maintenance
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 15 of 19

- User interface design
TypeFlow's frontend is implemented with React 19 and Tailwind CSS using a single token stylesheet (client/src/index.css)
supporting Light/Dark modes and English/Arabic (LTR/RTL) switching while keeping English passages and QWERTY keyboard
geometry strictly LTR. Figures 7a–7e show live rendered screenshots of the core screens.
Figure 7. UI — Key Application Screens (Landing, Authentication, Dashboard & Typing Practice)
Figure 7a — Public Landing Page (/) with Guest Practice CTA, EN/AR &
## Theme Controls
Figure 7b — Authentication Modal: Log In with Local Credentials & Google
OAuth 2.0 (/login)
Figure 7c — Expanded Registration Form with Experience Level, Goals &
Spam-Folder Verification Hint (/register)
Figure 7d — Authenticated Student Dashboard with Server
Recommendation, Daily Goal, XP & Streak (/dashboard)
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 16 of 19

Figure 7e — Adaptive / Guest Typing Session with Live Provisional Metrics, Accessibility Toggles & Interactive QWERTY Finger
## Guide (/practice)
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 17 of 19

- Testing design
TypeFlow uses a multi-layered automated test suite: 293 passing unit tests across 45 discovered test files (npm test), guarded
PostgreSQL integration tests (npm run test:integration), content-bundle validation (npm run content:validate), and Playwright
E2E browser tests (including WCAG 2.2 AA axe-core checks in Light/Dark and EN/AR). Table 6.1 documents twelve representative unit
test cases executed against the current v2 codebase.
6.1 Unit test cases
## Test
## ID
Class / functionScenarioInput / setupExpected result
## Actual
## /
status
## UT-
## 01
AuthService.registerExpanded
registration
validation
& role
stripping
Valid name, email,
password,
confirmPassword,
username + injected
role: 'ADMIN'
Persists STUDENT role, strips
unknown fields, rejects
duplicate username with 409
## USERNAME_TAKEN
## PASS
## UT-
## 02
AuthService.loginWithGooglePre-
account-
takeover
guard on
unverified
local
account
## Verified Google
OIDC profile
matching an existing
unverified local email
Rejects linking with 409
## EMAIL_UNVERIFIED_CONFLICT;
links only verified accounts
## PASS
## UT-
## 03
createMailer / verificationEmailTLS SMTP
transport &
## HTML XSS
escaping
Remote port
587/465 config; user
name containing
## <script>
Enforces TLS/STARTTLS; escapes
HTML entities in email
template; delivers over
loopback SMTP
## PASS
## UT-
## 04
GenerationService.isLlmPermittedForSpecLLM
restriction
strictly to
standalone
practice &
review
Specs for lesson,
course-bound
practice,
standalone
practice, and
review
Zero LLM calls and zero LLM-
cache reuse for courses/lessons;
LLM permitted only in
standalone practice/review
## PASS
## UT-
## 05
ScoringEngine.scoreSessionFixed
perfect,
corrected,
and
remaining-
error
metrics
## Canonical
insert/backspace
events with known
timestamps and
pauses
Exact Gross WPM, Net WPM,
## Raw Accuracy, Final Accuracy;
rejects client-supplied scores
## PASS
## UT-
## 06
ScoringEngine.validateLogRetired
timed
mode &
invalid
event
stream
rejection
## Non-monotonic
timestamps,
tampered sequence,
or retired mode:
## 'timed'
## Throws
ReplayValidationError
mapped to 422
## INVALID_SUBMISSION
## PASS
## UT-
## 07
AdaptiveEngine.eligibleUnlocksPrerequisite
## DAG
unlocking
& raw
accuracy
gate
KeyStat rows with
accuracy below vs.
above 95% threshold
and prerequisite
states
Unlocks successor key group
only when prerequisite group
keys meet accuracy & latency
gates
## PASS
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 18 of 19

## Test
## ID
Class / functionScenarioInput / setupExpected result
## Actual
## /
status
## UT-
## 08
spacedReview.assessKeyReviewSpaced-
review
stage
progression
& failure
reset
Due mastered keys
passing (≥ 97% raw
accuracy) vs. failing
review
Pass advances 1/3/7/14/30-day
schedule; fail resets key to
in_progress without
relocking groups
## PASS
## UT-
## 09
SessionService.submitIdempotent
retry &
conflicting
payload
rejection
Repeat submit with
identical vs. altered
event log on
completed session
Identical SHA-256 hash returns
saved result without extra XP;
mismatched hash returns 409
## SESSION_CONFLICT
## PASS
## UT-
## 10
CourseProgress.evaluateCourseSessionEffectVersioned
course
lesson
completion
& course
finish
Owned enrollment
bound to published
CourseVersion
passing final lesson
Appends lesson ID to
completedLessonIds and
transitions enrollment to
completed
## PASS
## UT-
## 11
progressResponseSchema / GET /progressUnified
## Practice +
## Course
progress
contract
Combined payload
of completed
sessions, shared
KeyStat array, and
enrollments
Validates unified DTO and
rejects missing or malformed
enrollment summaries
## PASS
## UT-
## 12
guestPassages & design-parity.test.jsGuest
## Practice
passages &
## EN/AR +
## Design
token
parity
Guest passage
lookup + full
comparison of
en.json/ar.json
and CSS tokens
Curated English QWERTY
passages resolve safely with
zero API writes; 100% EN/AR
key parity
## PASS


6.2 Test traceability
Test IDSRS Requirement ID(s)Automated Test File
UT-01SYS-1, SYS-2, SYS-65server/tests/unit/auth-registration.test.js
UT-02SYS-3, SYS-4, SYS-65server/tests/unit/google-oauth.test.js
UT-03SYS-2, SYS-5, SYS-6server/tests/unit/mailer.test.js
UT-04SYS-26, SYS-27, SYS-63server/tests/unit/llm-mode-restriction.test.js
UT-05SYS-29, SYS-30, SYS-31server/tests/unit/scoring.test.js
UT-06SYS-31, SYS-32, Decision 0014server/tests/unit/scoring.test.js
UT-07SYS-22, SYS-23, SYS-24server/tests/unit/adaptive.test.js
UT-08SYS-25, SYS-33server/tests/unit/review.test.js
UT-09SYS-34, SYS-35, SYS-37server/tests/unit/migrated-logic.test.js
UT-10SYS-57, SYS-59, SYS-60, SYS-64server/tests/unit/course-progress.test.js
UT-11SYS-38, SYS-68server/tests/unit/progress-contracts.test.js
UT-12SYS-53 – SYS-56, SYS-67, SYS-69client/tests/unit/guest-mode.test.js, design-
parity.test.js
TypeFlow — Software Design Document (SDD v2.0)Misr International University · Fall 2026
Version 2.0 — 18 December 2026Page 19 of 19

