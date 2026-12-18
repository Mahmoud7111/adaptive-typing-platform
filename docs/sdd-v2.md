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
Version 2.0 — 18 December 2026Page 1 of 19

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
Version 2.0 — 18 December 2026Page 2 of 19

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

