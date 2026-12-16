# TypeFlow system diagrams

**Status: design/report reference generated from the current implementation on 12 December 2026.** These diagrams describe the Student learning lifecycle, the session and content services, the domain model and the physical Prisma schema. They are not a deployment diagram, a security assessment or a promise that every SRS feature is complete.

Use this document for reports, presentations and design reviews. The [SRS](srs.md) owns required behaviour, the [API contract](api-contract.md) owns the HTTP boundary, the [architecture](architecture.md) owns module boundaries and [`server/prisma/schema.prisma`](../server/prisma/schema.prisma) owns the database schema. If a diagram and those sources disagree, the source document or schema wins.

## 1. Reading the diagrams

All diagrams use [Mermaid](https://mermaid.js.org/) so GitHub and VS Code can render them without committed image files.

| Diagram | UML view | Notation | Primary source |
| --- | --- | --- | --- |
| Activity 2.1 | Behavioural | Start/end circles, rounded actions, decision diamonds, guarded flows | `sessions/service.js`, `generation/service.js` |
| Activity 2.2 | Behavioural | Same activity notation with transaction and failure exits | `sessions/service.js`, `scoring/replay.js` |
| Sequence 3.1 | Behavioural | Solid synchronous calls, dashed returns, `alt`/`opt` fragments | `sessions/service.js`, `generation/*` |
| Sequence 3.2 | Behavioural | Same sequence notation with transaction boundaries | `sessions/service.js`, `gamification/service.js` |
| Class 4 | Structural | UML classes with stereotypes, attributes, operations, associations and dependencies | `server/src/modules/**` |
| ERD 5.1–5.3 | Structural/data | Crow's-foot cardinalities and key/field attributes | `server/prisma/schema.prisma` |

Mermaid has no native UML activity-diagram type. The activity diagrams therefore use Mermaid flowchart shapes that follow UML activity semantics:

- `((Start))` and `((End))` are initial and final nodes.
- `([Action])` is an action/activity.
- `{Decision}` is a decision or merge.
- Labelled arrows are guarded control flows.

The class diagram is a design model, not a claim that every box is a JavaScript `class`. Most backend units are ES modules that export functions. The `<<module>>` stereotype marks those units; `<<service>>` marks an object returned by a factory; `<<repository>>` marks persistence access; `<<contract>>` marks shared data shapes.

## 2. Activity diagrams

### 2.1 Prepare and issue an assignment

This activity covers the start request from the browser through validated text generation and persistence. It includes the SRS modes: placement, lesson, practice, review and timed.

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
        Fixed([Use fixed placement or review text])
        ValidateFixed([Validate fixed text against the specification])
        Persist([Persist TypingSession with captured rules and versions])
    end

    subgraph Generation["Generation service"]
        Lookup([Look up a compatible PracticeText cache entry])
        IsHit{Cache hit and revalidated?}
        TryLlm([Attempt bounded LLM generation])
        IsLlmValid{Valid LLM output?}
        Fallback([Build compatible curated words or constrained drills])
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
    Due -- Yes --> Fixed
    Resolve -- "lesson or course-bound practice" --> CourseBound
    CourseBound -- Yes --> LoadCourse
    CourseBound -- No --> Focus
    LoadCourse --> Prereq
    Prereq -- No --> Unmet([Return 409 PREREQUISITES_UNMET])
    Prereq -- Yes --> Focus
    Resolve -- "practice or timed" --> HasKeys
    Focus --> HasKeys
    HasKeys -- No --> NoCurriculum([Return 503 CONTENT_NOT_READY])
    HasKeys -- Yes --> BuildSpec
    BuildSpec --> IsFeasible
    IsFeasible -- No --> NotReady
    IsFeasible -- Yes --> Lookup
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
- Settings and content are validated before an assignment is created. Invalid content fails closed.
- Start guards are mode-specific: a completed placement returns `409 PLACEMENT_UNAVAILABLE`, a review with nothing due returns `409 NO_REVIEWS_DUE`, a lesson with unmet prerequisites returns `409 PREREQUISITES_UNMET`, and a mode with no eligible unlocked keys returns `503 CONTENT_NOT_READY`.
- Placement and review use fixed text; the other modes use the generation service.
- The generation service tries a compatibility-validated cache first, then a bounded LLM attempt, then a validated curated/drill fallback.
- The persisted `TypingSession` captures the effective rules, settings version, engine version and generation metadata.

**Important boundaries**

- A repeated start is not server-idempotent; the current API can create another assignment if a client retries a lost start response.
- A `lesson` request without an enrollment and lesson uses the first in-progress key group; if no group is available, start fails with `503 CONTENT_NOT_READY`.
- Placement text is the lower-case alphabet repeated; review text repeats each due mastered key. Neither is authored content.
- The assignment DTO does not return internal generation metadata. The database `rules.generation` snapshot is for audit and later review.
- If the LLM is unavailable, the fallback path is expected to succeed for valid starter content; an impossible specification returns `CONTENT_NOT_READY` instead of silently adding locked characters.

### 2.2 Submit, score and commit a result

This activity covers the authoritative submit path, including retry safety and every terminal state. It separates replay from learning, reward and course updates so the transaction boundary is visible.

```mermaid
flowchart TD
    Start((Start)) --> Finish([Student finishes the passage or the timer expires])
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

**What the diagram shows**

- The payload hash makes an identical retry return the saved result, while a different payload for a completed session is rejected.
- The server never trusts client scores; replay derives metrics and key evidence from the stored assignment text.
- Learning evidence, review scheduling, placement evidence, rewards and course progress are applied inside the same locked transaction as the result save.
- A failed write rolls back the whole result; the client can retry safely.

**Mode differences**

| Mode | Updates key learning | Earns rewards | Special handling |
| --- | --- | --- | --- |
| `placement` | No mastery or unlocks from normal evidence | No | Stores diagnostic evidence, marks placement complete and may put qualified groups in progress |
| `lesson` | Yes | Yes | Course-bound or shared key-group lesson; course progress may update |
| `practice` | Yes | Yes | Adaptive focus and difficulty; course progress may update when bound |
| `review` | Yes | Yes | Uses due mastered keys and saves the next spaced-review date or resets a failed key |
| `timed` | No | Yes | Fixed duration; scores events before the captured deadline |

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
        API-->>Web: Error envelope
        Web-->>Student: Show unavailable state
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
            Sessions->>Sessions: Derive lesson alphabet and selected keys
        end
    end
    Sessions->>DB: COMMIT read transaction
    alt Placement
        alt Placement already completed
            Sessions-->>API: 409 PLACEMENT_UNAVAILABLE
        else Placement available
            Sessions->>Sessions: Select a-z and fixed diagnostic text
        end
    else Review
        alt No mastered key is due
            Sessions-->>API: 409 NO_REVIEWS_DUE
        else Due review keys exist
            Sessions->>Sessions: Build repeated-key review text
        end
    else Practice, lesson or timed
        alt No eligible unlocked keys
            Sessions-->>API: 503 CONTENT_NOT_READY
        else Eligible keys exist
            opt Practice or lesson
                Sessions->>Adaptive: selectPracticeFocus
                Adaptive-->>Sessions: Focus keys
            end
            Sessions->>Adaptive: computeAdaptiveProfile
            Adaptive-->>Sessions: Difficulty and target length window
        end
    end
    alt Placement or review
        Sessions->>Spec: buildSpec for the fixed text length
        Spec-->>Sessions: Fixed-length spec
        alt Fixed specification is infeasible
            Sessions-->>API: 503 CONTENT_NOT_READY
        end
        Sessions->>Content: validateExerciseText on fixed text
        Content-->>Sessions: Validation result
        alt Fixed text is invalid
            Sessions-->>API: 503 CONTENT_NOT_READY
        end
    else Generated mode
        Sessions->>Spec: buildSpec with effective constraints
        Spec-->>Sessions: Effective spec and recorded relaxations
        alt Specification is infeasible
            Sessions-->>API: 503 CONTENT_NOT_READY
        end
        Sessions->>Generation: generateForSpec(spec, keys, content, relaxations)
        Generation->>DB: Look up PracticeText by compatibility cache key
        alt Cache hit and revalidated
            DB-->>Generation: Cached text
            Generation-->>Sessions: Source cache and strategy
        else Cache miss
            Generation->>LLM: Bounded generation request
            alt Valid LLM response
                LLM-->>Generation: Candidate text
                Generation->>Content: validateExerciseText on LLM text
                Generation->>DB: Upsert validated PracticeText
                Generation-->>Sessions: Source llm
            else Timeout, provider error or invalid output
                Generation->>Generation: generateFallback and revalidate
                alt Valid fallback
                    Generation-->>Sessions: Source fallback and strategy curated or drill
                else Invalid fallback
                    Generation-->>Sessions: CONTENT_NOT_READY
                end
            end
        end
        Note over Generation,DB: Every attempt outcome is recorded as a GenerationAttempt
    end
    Sessions->>DB: Create TypingSession with rules, versions and generation metadata
    Sessions->>DB: Attach GenerationAttempt rows to the session
    Sessions-->>API: Assignment DTO
    API-->>Web: 201 sessionId, text, source, issuedAt, expiresAt and rules
    Web-->>Student: Render passage and keyboard guide
```

**Notes**

- Settings and content loading happen outside the user-row transaction. The read transaction only protects owned learner state, including the enrollment and lesson snapshot used to resolve a course-bound alphabet.
- Course-bound prerequisites are checked inside that read transaction, before commit.
- Placement and review text is still spec-built and validated before persistence; they skip generation, not validation.
- The effective generation specification is persisted privately in `rules.generation`; the assignment response exposes the stable assignment contract instead.
- The `source` value reflects the path that produced the validated text (`cache`, `llm` or `fallback`). Starter development typically resolves to the fallback path because no LLM is configured.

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

    Student->>Web: Finish the passage or reach the timer
    Web->>API: POST /api/v1/sessions/:id/submit with events and finishTimeMs
    API->>API: Authenticate, require owner, validate schema and CSRF
    API->>Sessions: submit(userId, sessionId, input)
    Sessions->>Sessions: Canonicalize events and hash the payload with SHA-256
    Sessions->>DB: BEGIN and lock the User row
    Sessions->>DB: Read the owned TypingSession
    alt Session is missing
        Sessions-->>API: 404 NOT_FOUND
    else Completed with identical hash
        Sessions-->>API: Saved official result
    else Completed with different hash
        Sessions-->>API: 409 SESSION_CONFLICT
    else Abandoned or expired
        Sessions-->>API: 409 SESSION_UNAVAILABLE
    else Created and live
        Sessions->>Sessions: Check event count and clock tolerance
        Sessions->>Scoring: scoreSession(text, events, finishTimeMs, rules)
        Scoring->>Scoring: validateLog, replay and summarizeEvidence
        alt Replay or integrity failure
            Scoring-->>Sessions: ReplayValidationError
            Sessions-->>API: 422 INVALID_SUBMISSION
        else Replay valid
            Scoring-->>Sessions: Metrics, keyStats and pairStats
        end
        Sessions->>Sessions: Check minimum active time, inserts and maximum WPM
        alt Policy failure
            Sessions-->>API: 422 INVALID_SUBMISSION
        end
        Sessions->>Learning: updateKeyProgress with the mode gate result
        Learning->>DB: Update KeyStat evidence and unlock eligible groups
        opt Review mode
            Sessions->>DB: Save the spaced-review schedule or reset failed keys
        end
        opt Placement mode
            Sessions->>DB: Save placement evidence and mark placement complete
        end
        Sessions->>Rewards: applySessionRewards
        alt Mode earns rewards
            Rewards->>DB: Update User XP, level, streak and DailyActivity
            Rewards->>DB: Insert deduplicated XpEvent and badge rows
        else Mode does not earn rewards
            Rewards-->>Sessions: Zero reward result
        end
        opt Course-bound learning session
            Sessions->>Courses: evaluateCourseSessionEffect
            Courses->>DB: Update CourseEnrollment progress and status
        end
        Sessions->>DB: Update TypingSession result, metrics, hash and KeystrokeLog
        alt All writes succeed
            Sessions->>DB: COMMIT
            Sessions-->>API: Official result
        else Any write fails
            Sessions->>DB: ROLLBACK
            Sessions-->>API: Retryable persistence failure
        end
    end
    Note over Sessions,DB: Every error branch rolls back before returning its safe error code
    API-->>Web: Result or safe error envelope
    Web-->>Student: Show official metrics, rewards and next recommendation
```

**Notes**

- `scoreSession` is a thin orchestrator over `validateLog`, `replay` and `summarizeEvidence`. It never accepts a client-supplied score.
- `updateKeyProgress` records evidence even when a session misses the gate, but mastery and group unlocks are only applied when the captured rules pass.
- Rewards are deduplicated through `XpEvent` keys, and course progress uses the owned enrollment re-read under the same user lock.
- The keystroke log is retained separately from the result and expires according to the captured retention policy.

## 4. Class diagram

This diagram models the main runtime responsibilities. It deliberately leaves out presentation components and most admin-only course authoring details so the learning lifecycle stays readable.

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
            +resend(input)
            +login(input)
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
            +deleteUserByAdmin(actor, targetId)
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
            -assessReview(keyStats, reviewKeys, targetWpm)
            -applyPlacementEvidence(tx, userId, keyStats, rules, instant)
            -saveReviewSchedule(tx, userId, assessment, instant)
        }
        class GenerationService {
            <<service>>
            -client
            -textCache
            -totalBudgetMs
            +generateForSpec(params)
            +attachSessionAttempts(attempts, sessionId)
            -recordAttempt(entry)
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
            +backfillLegacyXpEvents(database, now)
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
            +deleteUser(actor, targetId)
            +getContent(actor)
            +validateContent(actor, bundle)
            +activateContent(actor, payload)
            +getSettings(actor)
            +activateSettings(actor, input)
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
            +minimumDrillLength(focusKeys, focusPairs, coverageCount)
            +isWordCompatible(word, allowedCharacters)
        }
        class FallbackGenerator {
            <<module>>
            +generateFallback(spec, options)
            +generatePracticeText(keys, random, wordCount, options)
            +selectPracticeFocus(keys, targetWpm, dueReviews, limit)
            +keyWeight(row, targetWpm)
            +seededRandom(seed)
        }
        class ExerciseValidator {
            <<module>>
            +validateExerciseText(text, spec, options)
            +findBlockedMatches(text, blockedWords)
            +normalizeWord(value)
        }
        class ContentBundleValidator {
            <<module>>
            +loadContentBundle(directory)
            +validateContentBundle(bundle)
            +getValidatedContent(options)
            +buildValidatedContentSnapshot(bundle)
        }
        class AdaptiveEngine {
            <<module>>
            +computeAdaptiveProfile(params)
            +calculateNextDifficulty(params)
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
            +evaluateObjectiveCompletion(lesson, score, prior, options)
            +isCourseCompleted(lessonStates)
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
            +findByIdOrSlug(identifier)
            +findEnrollmentForVersion(userId, versionId)
            +findOwnedEnrollment(userId, enrollmentId)
            +createEnrollment(data)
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
    }

    namespace Contracts {
        class GenerationSpec {
            <<contract>>
            +version
            +mode
            +allowedCharacters
            +focusKeys
            +focusPairs
            +difficulty
            +length
            +themeId
            +wordListIds
            +course
            +settingsVersion
            +engineVersion
            +contentVersion
            +validationVersion
        }
        class ContentBundle {
            <<contract>>
            +version
            +keyGroups
            +themes
            +wordLists
            +blockedWords
        }
        class SessionRules {
            <<contract>>
            +modePolicyVersion
            +pauseAllowed
            +scoringVersion
            +targetWpm
            +timezone
            +maxKeystrokes
            +durationMs
            +focusKeys
            +reviewKeys
            +courseContext
            +generation
        }
        class OfficialResult {
            <<contract>>
            +sessionId
            +status
            +metrics
            +passed
            +rewards
            +xpEarned
            +masteredKeys
            +unlockedKeys
            +problemKeys
        }
    }

    ExpressApp *-- ApiRouter
    ApiRouter --> AuthMiddleware
    ApiRouter --> SessionService : mounts student session routes
    ApiRouter --> CourseService : mounts course routes
    ApiRouter --> AdminService : mounts admin routes

    AuthMiddleware --> AuthService : login and logout
    AuthMiddleware --> UserService : profile operations

    SessionService --> GenerationService : obtains validated text
    SessionService --> ContentBundleValidator : loads validated content
    SessionService --> SpecBuilder : builds the effective spec
    SessionService --> AdaptiveEngine : selects focus and evaluates evidence
    SessionService --> StatsService : persists key progress
    SessionService --> ScoringEngine : replays the submission
    SessionService --> GamificationService : applies rewards
    SessionService --> CourseRepository : updates owned course progress

    GenerationService --> GenerationCache : cache lookup and store
    GenerationService --> LlmClient : bounded generation
    GenerationService --> FallbackGenerator : deterministic fallback
    GenerationService --> ExerciseValidator : validates every source

    ContentBundleValidator --> SpecBuilder : proves every group is feasible
    ContentBundleValidator --> FallbackGenerator : proves a fallback exists
    ContentBundleValidator --> ExerciseValidator : checks generated text
    SpecBuilder --> Feasibility : rebuilds impossible constraints

    CourseService --> CourseRepository : reads and writes enrollments
    CourseService --> CourseProgress : evaluates lesson outcomes
    AdminService --> ContentBundleValidator : validates and activates content
    AdminService --> SettingsService : activates immutable policy
    AdminService --> UserService : manages accounts

    CourseRepository --> PrismaClient : queries
    GenerationCache --> PrismaClient : reads and writes cache rows
    SettingsService --> PrismaClient : reads and writes versions
    GamificationService --> PrismaClient : writes rewards and activity
    AuthService --> PrismaClient : writes users and sessions

    SessionService ..> GenerationSpec : persists its effective form
    GenerationService ..> GenerationSpec : consumes
    ExerciseValidator ..> GenerationSpec : checks
    ContentBundleValidator ..> ContentBundle : validates
    SessionService ..> SessionRules : captures at start
    SessionService ..> OfficialResult : returns after submit
```

**Class-to-file mapping**

| Diagram class | Implementation |
| --- | --- |
| `ExpressApp` | `server/src/app.js` |
| `ApiRouter` | `server/src/routes.js` |
| `AuthMiddleware` | `server/src/middleware/auth.js` |
| `AuthService` | `server/src/modules/auth/service.js` |
| `UserService` | `server/src/modules/users/service.js` |
| `SessionService` | `server/src/modules/sessions/service.js` |
| `GenerationService` | `server/src/modules/generation/service.js` |
| `CourseService` | `server/src/modules/courses/service.js` |
| `GamificationService` | `server/src/modules/gamification/service.js` |
| `SettingsService` | `server/src/modules/settings/service.js` |
| `AdminService` | `server/src/modules/admin/service.js` |
| `SpecBuilder` | `server/src/modules/adaptive/buildSpec.js` |
| `Feasibility` | `server/src/modules/generation/feasibility.js` |
| `FallbackGenerator` | `server/src/modules/generation/fallbackGenerator.js` |
| `ExerciseValidator` | `server/src/modules/generation/validator.js` |
| `ContentBundleValidator` | `server/src/modules/generation/content.js` |
| `AdaptiveEngine` | `server/src/modules/adaptive/difficulty.js`, `mastery.js`, `statsUpdate.js` |
| `StatsService` | `server/src/modules/stats/service.js` |
| `ScoringEngine` | `server/src/modules/scoring/scoreSession.js`, `replay.js`, `logValidator.js`, `evidence.js` |
| `CourseProgress` | `server/src/modules/courses/service.js`, `progress.js` |
| `PrismaClient` | `server/src/db/prisma.js` and generated Prisma client |
| `CourseRepository` | `server/src/modules/courses/repository.js` |
| `GenerationCache` | `server/src/modules/generation/cache.js` |
| `LlmClient` | `server/src/integrations/llm/client.js` |

**Notes**

- `AdaptiveEngine` is a grouped responsibility: the implementation spreads pure difficulty, mastery and evidence functions across several modules. The grouping keeps the class diagram readable.
- `CourseProgress` also has a pure module (`progress.js`) and service-level orchestration (`service.js`). The class box represents both.
- The diagram does not imply inheritance. JavaScript module composition and factory functions are mapped to UML associations and dependencies.

## 5. Entity-relationship diagrams

The ERDs are physical models of [`schema.prisma`](../server/prisma/schema.prisma). They show primary keys, foreign keys, unique constraints, composite primary keys and crow's-foot cardinalities. Attributes are selected for operational meaning; the Prisma schema remains the exhaustive field list.

### 5.1 Identity, learning and session data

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
        string role
        boolean isActive
        datetime emailVerifiedAt
        datetime createdAt
        datetime updatedAt
        string name
        string timezone
        int targetWpm
        int dailyGoalMinutes
        boolean largeText
        boolean reducedPressure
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
        datetime updatedAt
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
        string engineVersion
        datetime startedAt
        datetime expiresAt
        datetime completedAt
        float durationMs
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
        string eventKey
        string type
        int amount
        string localDate
        string timezone
        json metadata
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

**Caveats**

- `KEY_STAT.key` is a single-character column, not a foreign key to `KEY_GROUP`. Group membership is a logical convention encoded in the `KEY_GROUP.keys` character string (for example `asdfjkl`); no database constraint enforces that a stat key belongs to a group.
- `XP_EVENT.sessionId` and `GenerationAttempt.sessionId` are correlation fields, not foreign keys. This preserves the reward ledger if a session row is removed or retained separately.
- `ADMIN_AUDIT_LOG.adminId` is optional because an audit entry survives deletion of the admin account.
- `USER.pendingEmail` is nullable but unique; it stores a requested email change before confirmation.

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
        string description
        string level
        string topic
        string status
        float estimatedHours
        string keyFocus
        json tags
        json prerequisites
        json objectives
        json units
        int revision
        datetime publishedAt
        datetime createdAt
        datetime updatedAt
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

**Caveats**

- A published `CourseVersion` is an immutable snapshot. Enrollments keep the version they captured even when a successor version is published.
- `COURSE_ENROLLMENT` has a unique `(userId, courseVersionId)` constraint, which makes identical enrollment retries idempotent.
- `WORD` and `BLOCKED_WORD` are the persisted content tables used by admin activation. The reviewed source files under `server/prisma/content/` remain the authoring and validation input.
- `USER` is repeated from ERD 5.1 only to keep the enrollment relationship readable.

### 5.3 Generation, jobs and community data

```mermaid
erDiagram
    direction TB

    USER |o--o{ FORUM_THREAD : authors
    FORUM_THREAD ||--o{ FORUM_POST : contains
    USER ||--o{ FORUM_POST : writes
    FORUM_POST ||--o{ FORUM_REPORT : receives
    USER ||--o{ FORUM_REPORT : reports

    USER {
        uuid id PK
        string email UK
    }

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

    FORUM_THREAD {
        uuid id PK
        uuid userId FK
        string title
        boolean isPinned
        boolean isHidden
        datetime createdAt
    }

    FORUM_POST {
        uuid id PK
        uuid threadId FK
        uuid userId FK
        string content
        boolean isHidden
        boolean isAccepted
        datetime createdAt
    }

    FORUM_REPORT {
        uuid id PK
        uuid postId FK
        uuid reporterId FK
        string reason
        string status
        datetime createdAt
    }
```

**Caveats**

- `PRACTICE_TEXT` is keyed by a compatibility hash, not by user or session. It stores validated text and the exact spec/content/validation/settings/cache versions used to produce it.
- `GENERATION_ATTEMPT.userId` and `GENERATION_ATTEMPT.sessionId` are diagnostic correlation fields without foreign keys, so attempt history can outlive a session.
- `JOB_RUN` is a durable lease/checkpoint record for maintenance and text pre-generation jobs. It has no foreign keys.
- `FORUM_THREAD.userId` is optional and set to null when an author deletes an account, preserving replies from other users. `FORUM_POST.userId` and `FORUM_REPORT.reporterId` are required and cascade.
- Forum routes and full moderation behaviour are not part of the current runtime boundary even though the schema concepts are retained.

## 6. Cross-diagram consistency

| Concept | Activity | Sequence | Class | ERD |
| --- | --- | --- | --- | --- |
| Content validation gates session start | 2.1 | 3.1 | `ContentBundleValidator`, `ExerciseValidator` | `KEY_GROUP`, `THEME`, `WORD`, `BLOCKED_WORD`, `PRACTICE_TEXT` |
| Effective generation spec | 2.1 | 3.1 | `SpecBuilder`, `Feasibility`, `GenerationSpec` | `PRACTICE_TEXT.spec` |
| Official replay and metrics | 2.2 | 3.2 | `ScoringEngine` | `TYPING_SESSION.result`, metric columns |
| Per-key learning evidence | 2.2 | 3.2 | `AdaptiveEngine`, `StatsService` | `KEY_STAT` |
| Rewards and streak | 2.2 | 3.2 | `GamificationService` | `XP_EVENT`, `DAILY_ACTIVITY`, `USER_BADGE` |
| Course lesson progress | 2.2 | 3.2 | `CourseService`, `CourseProgress` | `COURSE_ENROLLMENT` |
| Retry-safe result save | 2.2 | 3.2 | `SessionService`, `PrismaClient` | `TYPING_SESSION.payloadHash` |

## 7. Known limits of these models

- The diagrams describe the implemented backend boundary. The browser currently wires the practice flow; non-practice mode presentation and full course UI remain frontend integration work.
- Forum runtime routes and the complete admin analytics surface are not modelled as implemented behaviour.
- The activity and sequence diagrams show one representative start and submit path. Course authoring, admin content activation and account recovery have their own service flows and are intentionally outside this document.
- The ERDs do not attempt to reproduce PostgreSQL indexes, defaults, `onDelete` actions or every `@db` native type. Those details remain in `schema.prisma` and the additive migrations.
- Mermaid rendering can vary by viewer. The source blocks are the canonical diagram definitions; regenerate images from the Markdown rather than editing exported SVG files.
