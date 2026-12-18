# TypeFlow system diagrams

**Status: v2 design/report reference generated from the current implementation on 18 December 2026.** These diagrams describe the Student learning lifecycle, Guest Practice, Google OAuth 2.0 + local authentication, the session and content services, the pure domain model, and the 22 active PostgreSQL tables backing the live application.

Use this document for reports, presentations and design reviews. The [SRS](srs.md) (v1.5, Decision 0014) owns required behaviour, the [API contract](api-contract.md) owns the HTTP boundary, the [architecture](architecture.md) owns module boundaries and [`server/prisma/schema.prisma`](../server/prisma/schema.prisma) owns the database schema. If a diagram and those sources disagree, the source document or schema wins.

## 1. Reading the diagrams

All diagrams use [Mermaid](https://mermaid.js.org/) so GitHub and VS Code can render them without committed image files.

| Diagram | UML view | Notation | Primary source |
| --- | --- | --- | --- |
| Activity 2.1 | Behavioural | Start/end circles, rounded actions, decision diamonds, guarded flows | `sessions/service.js`, `generation/service.js` |
| Activity 2.2 | Behavioural | Same activity notation with transaction and failure exits | `sessions/service.js`, `scoring/replay.js` |
| Sequence 3.1 | Behavioural | Solid synchronous calls, dashed returns, `alt`/`opt` fragments | `sessions/service.js`, `generation/*` |
| Sequence 3.2 | Behavioural | Same sequence notation with transaction boundaries | `sessions/service.js`, `gamification/service.js` |
| Class 4 | Structural | UML classes with stereotypes, attributes, operations, associations and dependencies | `server/src/modules/**`, `server/src/integrations/**` |
| ERD 5.1–5.3 | Structural/data | Crow's-foot cardinalities and key/field attributes (22 active tables) | `server/prisma/schema.prisma` |

Mermaid has no native UML activity-diagram type. The activity diagrams therefore use Mermaid flowchart shapes that follow UML activity semantics:

- `((Start))` and `((End))` are initial and final nodes.
- `([Action])` is an action/activity.
- `{Decision}` is a decision or merge.
- Labelled arrows are guarded control flows.

The class diagram is a design model, not a claim that every box is a JavaScript `class`. Most backend units are ES modules that export functions. The `<<module>>` stereotype marks those units; `<<service>>` marks an object returned by a factory; `<<repository>>` marks persistence access; `<<contract>>` marks shared data shapes.

## 2. Activity diagrams

### 2.1 Prepare and issue a typing assignment

This activity covers the start request from the browser through validated text generation and persistence across the four v2 server session modes: `placement`, `lesson`, `practice`, and `review`. Per SRS §9.6 (`SYS-63`), LLM generation is permitted **strictly in standalone `practice` and `review`**; course lessons and course-bound practice serve authored/deterministic text only with zero LLM calls.

```mermaid
flowchart TD
    Start((Start)) --> Open([Student opens the typing screen and chooses a mode])

    subgraph Browser["Browser - React typing screen"]
        Open
        Request([Send POST /api/v1/sessions with session cookie and CSRF token])
        Render([Render the assigned text, rules and keyboard guide])
        ShowError([Show a safe error and the available recovery action])
    end

    subgraph API["Express API"]
        Auth([Authenticate the cookie session])
        IsStudent{Authenticated student?}
        Validate([Validate the start request schema and CSRF token])
        CallStart([Delegate to SessionService.start])
        Reject([Return 401, 403 or 400])
        Respond([Return 201 with the assignment DTO])
    end

    subgraph Service["Session, adaptive and content service"]
        LoadSettings([Load the active immutable SettingVersion])
        LoadContent([Load and validate the content bundle])
        IsReady{Settings and content valid?}
        Begin([Lock the User row and ensure KeyStat rows])
        Resolve{Requested mode}
        PlacementDone{Placement already completed?}
        LoadCourse([Load the owned enrollment and lesson snapshot])
        Prereq{Lesson prerequisites met?}
        CourseBound{Course enrollment and lesson supplied?}
        Focus([Select eligible keys and focus keys])
        HasKeys{Eligible unlocked keys available?}
        BuildSpec([Build a feasible generation specification])
        IsFeasible{Specification feasible?}
        Fixed([Use fixed placement text or authored lesson text])
        ValidateFixed([Validate fixed/authored text against the specification])
        Persist([Persist TypingSession with captured rules and versions])
    end

    subgraph Generation["Generation service (LLM restricted to standalone practice & review)"]
        AllowLlm{isLlmPermittedForSpec? standalone practice/review}
        Lookup([Look up a compatible PracticeText cache entry])
        IsHit{Cache hit and revalidated?}
        TryLlm([Attempt bounded LLM generation])
        IsLlmValid{Valid LLM output?}
        Fallback([Build deterministic curated words or constrained drills])
        IsFallbackValid{Validated fallback?}
    end

    Request --> Auth
    Auth --> IsStudent
    IsStudent -- No --> Reject
    IsStudent -- Yes --> Validate
    Validate --> CallStart
    CallStart --> LoadSettings
    LoadSettings --> LoadContent
    LoadContent --> IsReady
    IsReady -- No --> NotReady([Return 503 CONTENT_NOT_READY])
    IsReady -- Yes --> Begin
    Begin --> Resolve
    Resolve -- placement --> PlacementDone
    PlacementDone -- Yes --> PlacementUnavailable([Return 409 PLACEMENT_UNAVAILABLE])
    PlacementDone -- No --> Fixed
    Resolve -- review --> Due{Mastered review keys due?}
    Due -- No --> NoReviews([Return 409 NO_REVIEWS_DUE])
    Due -- Yes --> Focus
    Resolve -- "lesson or course-bound practice" --> CourseBound
    CourseBound -- Yes --> LoadCourse
    CourseBound -- No --> Focus
    LoadCourse --> Prereq
    Prereq -- No --> Unmet([Return 409 PREREQUISITES_UNMET])
    Prereq -- Yes --> AuthoredCheck{Lesson has authored text?}
    AuthoredCheck -- Yes --> Fixed
    AuthoredCheck -- No --> Focus
    Resolve -- "standalone practice" --> Focus
    Focus --> HasKeys
    HasKeys -- No --> NoCurriculum([Return 503 CONTENT_NOT_READY])
    HasKeys -- Yes --> BuildSpec
    BuildSpec --> IsFeasible
    IsFeasible -- No --> NotReady
    IsFeasible -- Yes --> AllowLlm
    AllowLlm -- Yes --> Lookup
    AllowLlm -- No (courses/lessons) --> Fallback
    Lookup --> IsHit
    IsHit -- Yes --> Persist
    IsHit -- No --> TryLlm
    TryLlm --> IsLlmValid
    IsLlmValid -- Yes --> Persist
    IsLlmValid -- No --> Fallback
    Fallback --> IsFallbackValid
    IsFallbackValid -- No --> NotReady
    IsFallbackValid -- Yes --> Persist
    Fixed --> ValidateFixed
    ValidateFixed --> FixedValid{Text valid?}
    FixedValid -- No --> NotReady
    FixedValid -- Yes --> Persist
    Persist --> Respond
    Respond --> Render
    Render --> End((End))
    Reject --> End
    NotReady --> ShowError
    NoReviews --> ShowError
    Unmet --> ShowError
    PlacementUnavailable --> ShowError
    NoCurriculum --> ShowError
    ShowError --> End
```

**What the diagram shows**

- Authentication, role and CSRF checks happen before the session service is called.
- Settings and content are validated before an assignment is created. Invalid content fails closed (`503 CONTENT_NOT_READY`).
- Start guards are mode-specific: a completed placement returns `409 PLACEMENT_UNAVAILABLE`, a review with nothing due returns `409 NO_REVIEWS_DUE`, a lesson with unmet prerequisites returns `409 PREREQUISITES_UNMET`, and a mode with no eligible unlocked keys returns `503 CONTENT_NOT_READY`.
- **LLM restriction (`SYS-63`):** `isLlmPermittedForSpec()` in `generation/service.js` and `allowLlm` in `sessions/service.js` enforce that cache/LLM generation runs **strictly in standalone `practice` and `review`**, while courses (`lesson` and course-bound practice) serve validated authored text or deterministic fallback with zero LLM calls and zero LLM-cache reuse.
- Unauthenticated visitors on `/practice` use **Guest Mode** (`SYS-67`) with local curated passages (`client/src/features/guest/guestPassages.js`) and zero protected `/api/v1/sessions` requests.

### 2.2 Submit, score and commit a result

This activity covers the authoritative submit path, including retry safety and every terminal state. It separates replay from learning, reward and course updates so the transaction boundary is visible.

```mermaid
flowchart TD
    Start((Start)) --> Finish([Student finishes the passage])
    Finish --> Send([Send canonical events and finishTimeMs with cookie and CSRF])
    Send --> Gate([Authenticate and validate the submission schema])
    Gate --> Begin([Begin transaction and lock the User row])
    Begin --> Owned{Owned session found?}
    Owned -- No --> NotFound([Roll back and return 404 NOT_FOUND])
    Owned -- Yes --> State{Session state and payload hash}
    State -- "completed with same hash" --> Saved([Return the saved official result])
    State -- "completed with different hash" --> Conflict([Roll back and return 409 SESSION_CONFLICT])
    State -- "abandoned or expired" --> Unavailable([Roll back and return 409 SESSION_UNAVAILABLE])
    State -- created --> Limits{Event count and finish time within captured limits?}
    Limits -- No --> Invalid([Roll back and return 422 INVALID_SUBMISSION])
    Limits -- Yes --> Replay([Validate and replay events against stored text])
    Replay --> ReplayValid{Event stream and integrity rules pass?}
    ReplayValid -- No --> Invalid
    ReplayValid -- Yes --> Policy{Active time, inserts and speed within policy?}
    Policy -- No --> Invalid
    Policy -- Yes --> Score([Derive official metrics and per-key evidence])
    Score --> Learning{Mode updates learning?}
    Learning -- Yes --> Evidence([Update KeyStat evidence, mastery and eligible unlocks])
    Learning -- No --> Placement{Placement mode?}
    Evidence --> Review{Review mode?}
    Review -- Yes --> Schedule([Save review schedule or reset failed mastered keys])
    Review -- No --> Placement
    Schedule --> Placement
    Placement -- Yes --> PlacementSave([Save placement evidence and mark placement complete])
    Placement -- No --> Rewards{Mode earns rewards?}
    PlacementSave --> Rewards
    Rewards -- Yes --> Apply([Apply XP, level, streak, daily activity and badges])
    Rewards -- No --> Course{Course-bound learning session?}
    Apply --> Course
    Course -- Yes --> CourseUpdate([Evaluate lesson objective and update enrollment progress])
    Course -- No --> Commit([Save completed session, result hash and keystroke log])
    CourseUpdate --> Commit
    Commit --> CommitOk{All transaction writes succeed?}
    CommitOk -- Yes --> Committed([Commit transaction and return official result])
    CommitOk -- No --> Retry([Roll back and return a retryable failure])
    Committed --> End((End))
    Saved --> End
    NotFound --> End
    Conflict --> End
    Unavailable --> End
    Invalid --> End
    Retry --> End
```

**Mode differences (v2 — 4 server modes + Guest Practice)**

| Mode | Updates key learning | Earns rewards | Special handling |
| --- | --- | --- | --- |
| `placement` | Diagnostic only | No | Stores diagnostic evidence, marks `placementDone = true` and unlocks qualified initial groups |
| `lesson` | Yes | Yes | Course-bound or shared key-group lesson; authored/deterministic text only (zero LLM); updates `CourseEnrollment` when bound |
| `practice` | Yes | Yes | Adaptive focus and difficulty; LLM-assisted + cache + fallback in standalone mode; deterministic only when course-bound |
| `review` | Yes | Yes | Uses due mastered keys; LLM-assisted + fallback; advances `reviewStage` or resets failed mastered keys to `in_progress` |
| *Guest Practice* | No (client-only) | No | Local curated passages on `/practice`; instant provisional metrics; zero database writes |

## 3. Sequence diagrams

### 3.1 Start a session and obtain validated text

```mermaid
sequenceDiagram
    autonumber
    actor Student
    participant Web as React typing screen
    participant API as Express API
    participant Sessions as SessionService
    participant Content as Content bundle and text validator
    participant Spec as SpecBuilder and feasibility
    participant Adaptive as Adaptive engine
    participant Generation as GenerationService
    participant DB as PostgreSQL via Prisma
    participant LLM as LLM provider

    Student->>Web: Choose a mode and start
    Web->>API: POST /api/v1/sessions with cookie and CSRF
    API->>API: Authenticate, require STUDENT, validate schema and CSRF
    API->>Sessions: start(user, input)
    Sessions->>DB: Read active SettingVersion
    DB-->>Sessions: Policy values and version id
    Sessions->>Content: getValidatedContent()
    alt Content is invalid
        Content-->>Sessions: ContentValidationError
        Sessions-->>API: 503 CONTENT_NOT_READY
    else Content is valid
        Content-->>Sessions: Key groups, themes, word lists and blocked words
    end
    Sessions->>DB: BEGIN, lock User row, ensure KeyStat rows
    Sessions->>DB: Read unlocked keys, key groups, due reviews, recent text and course context
    alt Course-bound request with enrollmentId and lessonId
        Sessions->>DB: Read owned CourseEnrollment and CourseVersion lesson
        alt Enrollment or lesson missing
            Sessions-->>API: 404 NOT_FOUND
        else Prerequisite missing
            Sessions-->>API: 409 PREREQUISITES_UNMET
        else Course lesson is valid
            Sessions->>Sessions: Derive lesson alphabet, authored text & allowLlm = false
        end
    end
    Sessions->>DB: COMMIT read transaction
    alt Placement or authored course lesson
        Sessions->>Spec: buildSpec for fixed/authored text length
        Sessions->>Content: validateExerciseText on fixed/authored text
    else Standalone practice or review (allowLlm = true)
        Sessions->>Adaptive: selectPracticeFocus & computeAdaptiveProfile
        Sessions->>Spec: buildSpec with effective constraints
        Sessions->>Generation: generateForSpec(spec, keys, content, allowLlm: true)
        Generation->>DB: Look up PracticeText by compatibility cache key
        alt Cache hit and revalidated
            DB-->>Generation: Cached text (source: cache)
        else Cache miss
            Generation->>LLM: Bounded generation request
            alt Valid LLM response
                LLM-->>Generation: Candidate text
                Generation->>Content: validateExerciseText
                Generation->>DB: Upsert validated PracticeText (source: llm)
            else Timeout, provider error or invalid output
                Generation->>Generation: generateFallback and revalidate (source: fallback)
            end
        end
    else Course lesson without authored text (allowLlm = false)
        Sessions->>Generation: generateForSpec(spec, keys, content, allowLlm: false)
        Generation->>Generation: Deterministic curated/drill fallback only (zero LLM calls)
    end
    Sessions->>DB: Create TypingSession with rules, versions & attach GenerationAttempts
    Sessions-->>API: Assignment DTO
    API-->>Web: 201 sessionId, text, source, issuedAt, expiresAt and rules
    Web-->>Student: Render passage and keyboard guide
```

### 3.2 Submit a session and persist the official result

```mermaid
sequenceDiagram
    autonumber
    actor Student
    participant Web as React typing screen
    participant API as Express API
    participant Sessions as SessionService
    participant Scoring as Scoring engine
    participant Learning as Adaptive and stats
    participant Rewards as GamificationService
    participant Courses as CourseService
    participant DB as PostgreSQL via Prisma

    Student->>Web: Finish the passage
    Web->>API: POST /api/v1/sessions/:id/submit with events and finishTimeMs
    API->>API: Authenticate, require owner, validate schema and CSRF
    API->>Sessions: submit(userId, sessionId, input)
    Sessions->>Sessions: Canonicalize events and hash payload with SHA-256
    Sessions->>DB: BEGIN and lock User row; read owned TypingSession
    alt Session missing / conflict / expired
        Sessions-->>API: 404 / 409 (or saved result on identical hash)
    else Created and live
        Sessions->>Scoring: scoreSession(text, events, finishTimeMs, rules)
        Scoring->>Scoring: validateLog -> replay -> summarizeEvidence
        alt Replay or policy failure
            Sessions-->>API: 422 INVALID_SUBMISSION
        else Valid submission
            Sessions->>Learning: updateKeyProgress(tx, userId, keyStats, rules)
            Learning->>DB: Update KeyStat evidence, mastery & unlocks (+ review/placement)
            opt Mode earns rewards (lesson, practice, review)
                Sessions->>Rewards: applySessionRewards(tx, metrics, user)
                Rewards->>DB: Update User XP, level, streak, DailyActivity, XpEvent & Badges
            end
            opt Course-bound learning session
                Sessions->>Courses: evaluateCourseSessionEffect(tx, enrollment, metrics)
                Courses->>DB: Update CourseEnrollment completedLessonIds & status
            end
            Sessions->>DB: Update TypingSession (result, hash) & insert KeystrokeLog
            Sessions->>DB: COMMIT (or ROLLBACK on any error)
            Sessions-->>API: Official result DTO
        end
    end
    API-->>Web: 200 Official result or safe error envelope
    Web-->>Student: Display official metrics, rewards & next recommendation
```

## 4. Class diagram

```mermaid
classDiagram
    direction TB

    namespace HTTP {
        class ExpressApp {
            <<module>>
            +createApp(deps)
        }
        class ApiRouter {
            <<module>>
            +createRoutes(deps)
        }
        class AuthMiddleware {
            <<module>>
            +createAuthMiddleware(deps)
            +requireRole(role)
            +requireOwner(resolveOwnerId)
            +csrf(config)
        }
    }

    namespace Services {
        class AuthService {
            <<service>>
            +register(input)
            +verify(input)
            +login(input)
            +loginWithGoogle(profile)
            +logout(sessionId)
            +forgot(input)
            +reset(input)
        }
        class UserService {
            <<service>>
            +update(userId, input)
            +listForAdmin(actor, filters)
            +createAdmin(actor, input)
            +deactivateUser(actor, targetId)
            +changePassword(user, input)
            +remove(user, input)
        }
        class SessionService {
            <<service>>
            -database
            -now
            -random
            -generationService
            +start(user, input)
            +submit(userId, sessionId, input)
            +abandon(userId, sessionId)
            +history(userId)
            +get(userId, sessionId)
        }
        class GenerationService {
            <<service>>
            -client
            -textCache
            -totalBudgetMs
            +isLlmPermittedForSpec(spec)
            +generateForSpec(params)
            +attachSessionAttempts(attempts, sessionId)
        }
        class CourseService {
            <<service>>
            +catalog(filters)
            +detail(identifier)
            +myEnrollments(userId)
            +enroll(userId, identifier)
            +ownedPath(userId, enrollmentId)
        }
        class GamificationService {
            <<service>>
            +applySessionRewards(tx, params)
            +getGamificationSummary(database, userId, now)
        }
        class SettingsService {
            <<service>>
            +getActive()
            +getById(versionId)
            +activate(actorAdmin, input)
        }
        class AdminService {
            <<service>>
            +listUsers(actor, filters)
            +createAdmin(actor, input)
            +deactivateUser(actor, targetId)
            +revokeUserSessions(actor, targetId)
            +listAuditLogs(actor, filters)
        }
    }

    namespace Domain {
        class SpecBuilder {
            <<module>>
            +buildSpec(input)
            +buildLengthWindow(target, tolerance)
        }
        class Feasibility {
            <<module>>
            +assessFeasibility(spec, content)
            +isWordCompatible(word, allowedCharacters)
        }
        class FallbackGenerator {
            <<module>>
            +generateFallback(spec, options)
            +selectPracticeFocus(keys, targetWpm, dueReviews)
        }
        class ExerciseValidator {
            <<module>>
            +validateExerciseText(text, spec, options)
            +findBlockedMatches(text, blockedWords)
        }
        class ContentBundleValidator {
            <<module>>
            +loadContentBundle(directory)
            +validateContentBundle(bundle)
            +getValidatedContent(options)
        }
        class AdaptiveEngine {
            <<module>>
            +computeAdaptiveProfile(params)
            +updateKeyEvidence(row, sample, rules)
            +eligibleUnlocks(groups, stats)
        }
        class StatsService {
            <<module>>
            +ensureKeyProgress(tx, userId)
            +updateKeyProgress(tx, userId, keyStats, rules, now)
            +skipPlacementService(tx, userId)
        }
        class ScoringEngine {
            <<module>>
            +scoreSession(input)
            +replay(text, events, finishTimeMs, rules)
            +validateLog(text, events, finishTimeMs, rules)
            +summarizeEvidence(observations)
        }
        class CourseProgress {
            <<module>>
            +evaluateCourseSessionEffect(params)
            +resolveLessonAlphabet(lesson, version, options)
            +evaluateObjectiveCompletion(lesson, score, prior)
        }
    }

    namespace Infrastructure {
        class PrismaClient {
            <<repository>>
            +$transaction(callback)
            +$queryRaw(strings, values)
            +user
            +typingSession
            +keyStat
            +courseEnrollment
        }
        class CourseRepository {
            <<repository>>
            +listPublished(filters)
            +findOwnedEnrollment(userId, enrollmentId)
            +updateEnrollmentProgress(enrollmentId, data)
        }
        class GenerationCache {
            <<repository>>
            +buildGenerationCacheKey(spec)
            +lookupValid(spec, options)
            +store(params)
        }
        class LlmClient {
            <<interface>>
            +isConfigured
            +generate(params)
        }
        class GoogleOAuthClient {
            <<module>>
            +buildAuthorizationUrl(config, state)
            +exchangeCodeAndVerifyIdToken(config, code, verifier)
        }
        class MailerService {
            <<module>>
            +createMailer(config)
            +verificationEmail(params)
            +passwordResetEmail(params)
        }
    }

    ExpressApp *-- ApiRouter
    ApiRouter --> AuthMiddleware
    ApiRouter --> SessionService
    ApiRouter --> CourseService
    ApiRouter --> AdminService
    AuthMiddleware --> AuthService
    AuthMiddleware --> UserService
    AuthService --> GoogleOAuthClient
    AuthService --> MailerService
    AuthService --> PrismaClient
    SessionService --> GenerationService
    SessionService --> ContentBundleValidator
    SessionService --> SpecBuilder
    SessionService --> AdaptiveEngine
    SessionService --> StatsService
    SessionService --> ScoringEngine
    SessionService --> GamificationService
    SessionService --> CourseRepository
    GenerationService --> GenerationCache
    GenerationService --> LlmClient
    GenerationService --> FallbackGenerator
    GenerationService --> ExerciseValidator
    CourseService --> CourseRepository
    CourseService --> CourseProgress
    CourseRepository --> PrismaClient
    GenerationCache --> PrismaClient
    GamificationService --> PrismaClient
```

## 5. Entity-relationship diagrams (22 active PostgreSQL tables)

The ERDs are physical models of the 22 core active runtime tables in [`server/prisma/schema.prisma`](../server/prisma/schema.prisma). Note: `schema.prisma` also defines a 23rd model (`GameScore`, Decision 0014 / `SYS-66`) reserved for signed-in arcade/contest scores kept strictly separate from adaptive `KeyStat` mastery.

### 5.1 Identity, learning, sessions and gamification

```mermaid
erDiagram
    direction TB

    USER ||--o{ AUTH_SESSION : owns
    USER ||--o{ EMAIL_TOKEN : receives
    USER ||--o{ KEY_STAT : accumulates
    KEY_GROUP |o--o{ KEY_GROUP : prerequisite
    SETTING_VERSION ||--o{ TYPING_SESSION : governs
    USER ||--o{ TYPING_SESSION : starts
    TYPING_SESSION ||--o| KEYSTROKE_LOG : captures
    USER ||--o{ DAILY_ACTIVITY : records
    USER ||--o{ USER_BADGE : earns
    BADGE ||--o{ USER_BADGE : awarded_as
    USER ||--o{ XP_EVENT : receives
    USER |o--o{ ADMIN_AUDIT_LOG : performs

    USER {
        uuid id PK
        string email UK
        string pendingEmail UK
        string passwordHash
        string googleId UK
        string authProvider
        string role
        boolean isActive
        datetime emailVerifiedAt
        string name
        string username UK
        string experienceLevel
        string timezone
        int targetWpm
        int dailyGoalMinutes
        string themePreference
        string uiLocale
        boolean placementDone
        int xp
        int level
        int streak
        string lastPracticeDate
    }

    AUTH_SESSION {
        uuid id PK
        uuid userId FK
        datetime createdAt
        datetime expiresAt
        datetime revokedAt
    }

    EMAIL_TOKEN {
        string hash PK
        uuid userId FK
        string purpose
        datetime expiresAt
    }

    KEY_GROUP {
        int id PK
        string name
        string keys
        int prerequisiteId FK
        boolean isActive
    }

    KEY_STAT {
        uuid userId PK, FK
        string key PK
        string status
        float accuracy
        float avgMs
        int attempts
        int latencySamples
        int sessions
        int reviewStage
        datetime lastReviewAt
        datetime nextReviewAt
    }

    SETTING_VERSION {
        string id PK
        json values
        datetime createdAt
    }

    TYPING_SESSION {
        uuid id PK
        uuid userId FK
        string mode
        string text
        string source
        string status
        json rules
        string settingsId FK
        float grossWpm
        float netWpm
        float rawAccuracy
        float finalAccuracy
        int xpEarned
        string payloadHash
        json result
    }

    KEYSTROKE_LOG {
        uuid sessionId PK, FK
        json events
        datetime expiresAt
    }

    DAILY_ACTIVITY {
        uuid userId PK, FK
        string localDate PK
        string timezone
        float durationMs
    }

    BADGE {
        int id PK
        string code UK
        string name
        string description
    }

    USER_BADGE {
        uuid userId PK, FK
        int badgeId PK, FK
        datetime earnedAt
    }

    XP_EVENT {
        uuid id PK
        uuid userId FK
        uuid sessionId
        string eventKey UK
        string type
        int amount
        string localDate
        datetime createdAt
    }

    ADMIN_AUDIT_LOG {
        uuid id PK
        uuid adminId FK
        string action
        string targetType
        string targetId
        json details
        datetime createdAt
    }
```

### 5.2 Courses and authored content

```mermaid
erDiagram
    direction TB

    USER ||--o{ COURSE_ENROLLMENT : enrolls
    COURSE ||--o{ COURSE_VERSION : has
    COURSE ||--o{ COURSE_ENROLLMENT : offers
    COURSE_VERSION ||--o{ COURSE_ENROLLMENT : captured_by
    THEME |o--o{ WORD : groups

    USER {
        uuid id PK
        string email UK
    }

    COURSE {
        uuid id PK
        string slug UK
        datetime createdAt
        datetime updatedAt
    }

    COURSE_VERSION {
        uuid id PK
        uuid courseId FK
        string versionLabel
        string title
        string level
        string topic
        string status
        float estimatedHours
        string keyFocus
        json prerequisites
        json objectives
        json units
        int revision
        datetime publishedAt
    }

    COURSE_ENROLLMENT {
        uuid id PK
        uuid userId FK
        uuid courseId FK
        uuid courseVersionId FK
        string status
        string_array completedLessonIds
        datetime enrolledAt
        datetime lastActiveAt
        datetime completedAt
    }

    THEME {
        int id PK
        string name UK
        boolean isActive
    }

    WORD {
        int id PK
        string word UK
        int themeId FK
    }

    BLOCKED_WORD {
        string word PK
    }
```

### 5.3 Generation cache and background jobs

```mermaid
erDiagram
    direction TB

    PRACTICE_TEXT {
        uuid id PK
        string cacheKey UK
        string text
        string source
        string specVersion
        string contentVersion
        string validationVersion
        string settingsVersion
        string cacheVersion
        json spec
        json relaxations
        datetime expiresAt
        datetime createdAt
        datetime lastUsedAt
    }

    GENERATION_ATTEMPT {
        uuid id PK
        uuid userId
        uuid sessionId
        string cacheKey
        string provider
        string model
        int attemptNumber
        string outcome
        int durationMs
        string errorCode
        json relaxations
        datetime createdAt
    }

    JOB_RUN {
        string jobName PK
        string status
        string claimOwner
        datetime claimExpiresAt
        datetime lastStartedAt
        datetime lastCompletedAt
        datetime nextRunAt
        json checkpoint
        int consecutiveFailures
        string lastErrorSummary
        datetime updatedAt
    }
```

## 6. Cross-diagram consistency

| Concept | Activity | Sequence | Class | ERD |
| --- | --- | --- | --- | --- |
| Content validation gates start | 2.1 | 3.1 | `ContentBundleValidator`, `ExerciseValidator` | `KEY_GROUP`, `THEME`, `WORD`, `BLOCKED_WORD`, `PRACTICE_TEXT` |
| LLM restricted to practice & review | 2.1 | 3.1 | `GenerationService.isLlmPermittedForSpec` | `PRACTICE_TEXT`, `GENERATION_ATTEMPT` |
| Official replay and metrics | 2.2 | 3.2 | `ScoringEngine` | `TYPING_SESSION.result`, `KEYSTROKE_LOG` |
| Per-key learning evidence | 2.2 | 3.2 | `AdaptiveEngine`, `StatsService` | `KEY_STAT` |
| Rewards and streak | 2.2 | 3.2 | `GamificationService` | `XP_EVENT`, `DAILY_ACTIVITY`, `USER_BADGE` |
| Versioned course progress | 2.1, 2.2 | 3.1, 3.2 | `CourseService`, `CourseProgress` | `COURSE`, `COURSE_VERSION`, `COURSE_ENROLLMENT` |
| Google OAuth 2.0 & local auth | — | — | `AuthService`, `GoogleOAuthClient`, `MailerService` | `USER`, `AUTH_SESSION`, `EMAIL_TOKEN` |
