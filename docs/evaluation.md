# TypeFlow Adaptive Evaluation & Volunteer Pilot Protocol (BE-23)

**Status: reproducible simulation results recorded on 13 December 2026 (`be23-sim-v1`); human volunteer usability pilot protocol prepared and pending live human sessions. Linked in the BE-25 academic handoff ([acceptance-handoff.md](acceptance-handoff.md)).**

> [!IMPORTANT]
> Simulation shows policy behavior under explicit, policy-neutral mathematical assumptions — **not proof that humans learn faster** (SRS §15). All reported deltas include multi-seed variability (`mean ± sd` and `95% CI`) and must be interpreted alongside their uncertainty and model limitations.

## 1. Reproduction command & configuration

Any developer can reproduce the exact tables below from the repository root with zero database or LLM dependencies:

```powershell
npm run simulate
```

Optional flags:

- `--seeds=101,202,303,404,505,606,707,808` (default 8 seeds)
- `--budget=24` (equal practice/review sessions per policy)
- `--target-wpm=40` (captured target speed)
- `--profile-set=reporting|tuning` (disjoint reporting vs tuning profile sets)
- `--json` (machine-readable JSON output)

| Parameter | Value | Source |
| --- | --- | --- |
| Config version | `be23-sim-v1` | `server/src/scripts/simulate/typists.js` |
| PRNG | Deterministic Mulberry32 + Box-Muller | `createSeededRng` |
| Curriculum groups | Home row (`asdfjkl`), Index reach (`gh`), Top row (`qwertyuiop`), Bottom row (`zxcvbnm`) | Matches `server/prisma/content/keygroups.json` |
| Scoring & mastery engine | Real TypeFlow pure modules (`scoreSession`, `updateKeyEvidence`, `eligibleUnlocks`, `calculateNextDifficulty`, `spacedReview.js`, `fallbackGenerator.js`) | `server/src/modules/` |
| Equal practice budget | 24 sessions × 100 characters (`2400` total characters, 1 simulated day per session) | Both `adaptive` and `fixed` via `normalizePassageBudget` |
| Held-out assessment | 150-character unseen pangram covering all 26 lowercase letters (`learn: false`) | `HELD_OUT_ASSESSMENT_TEXT` in `assessment.js` |
| Separate course progress | `foundations` (3 lessons) and `fluency` (2 lessons) sharing one user `KeyStat` map | `SIMULATION_COURSES` in `policies.js` |

## 2. Neutrality & anti-bias design

1. **Disjoint tuning vs reporting profiles:** `TUNING_PROFILES` (`tuning-balanced`, `tuning-erratic`) are completely separate from `REPORTING_PROFILES` (`novice`, `slow-accurate`, `fast-inaccurate`, `uneven-keys`).
2. **Policy-neutral learner model:** In `simulateTypingEvents`, latent per-key latency and error probability improve by the exact same diminishing-returns formula per typed character regardless of whether `adaptive` or `fixed` generated the passage. Higher difficulty applies the same mild cognitive-load multiplier (`+4%` latency, `+5%` error probability per level above 1) under every policy, and daily forgetting (`dailyDecayRate`) applies equally to all keys.
3. **Identical initial state & scoring:** Both policies start from identical cloned latent skill states, identical initial `KeyStat` rows, identical seed streams, and identical `scoreSession` / `updateKeyEvidence` / `eligibleUnlocks` rules.

## 3. Reproducible reporting results (`be23-sim-v1`, 8 seeds, 24 sessions, 40 WPM target)

| Profile | Policy | Chars Practiced | Held-out Net WPM (mean ± sd, 95% CI) | Held-out Raw Acc % (mean ± sd, 95% CI) | Weak Keys Left | Mastered Keys | Unlocked Keys | Courses (Foundations / Fluency) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Novice typist | adaptive | 2400 | 21.59 ± 2.12 (95% CI ±1.47) | 94.42 ± 1.95 (95% CI ±1.35) | 18.8 ± 0.7 | 6.1 ± 0.6 | 8.8 ± 0.7 | 1.3/3 · 0.3/2 |
| Novice typist | fixed | 2400 | 21.82 ± 2.15 (95% CI ±1.49) | 94.42 ± 1.95 (95% CI ±1.35) | 18.0 ± 0.9 | 7.4 ± 0.7 | 10.3 ± 3.5 | 1.5/3 · 0.5/2 |
| *Novice typist Δ (adaptive − fixed)* | — | 0 | -0.23 | +0.00 | +0.8 | -1.3 | — | — |
| Slow-accurate typist | adaptive | 2400 | 30.25 ± 1.27 (95% CI ±0.88) | 98.70 ± 1.13 (95% CI ±0.79) | 16.8 ± 0.5 | 8.0 ± 0.9 | 16.5 ± 4.6 | 2.0/3 · 1.0/2 |
| Slow-accurate typist | fixed | 2400 | 30.06 ± 1.76 (95% CI ±1.22) | 98.70 ± 1.13 (95% CI ±0.79) | 16.8 ± 0.5 | 8.8 ± 0.5 | 16.5 ± 4.6 | 2.1/3 · 1.0/2 |
| *Slow-accurate typist Δ (adaptive − fixed)* | — | 0 | +0.19 | +0.00 | +0.0 | -0.8 | — | — |
| Fast-inaccurate typist | adaptive | 2400 | 37.80 ± 4.14 (95% CI ±2.87) | 91.30 ± 1.98 (95% CI ±1.37) | 19.0 ± 0.0 | 5.1 ± 0.8 | 7.8 ± 1.0 | 1.0/3 · 0.0/2 |
| Fast-inaccurate typist | fixed | 2400 | 37.51 ± 3.34 (95% CI ±2.32) | 91.21 ± 1.52 (95% CI ±1.05) | 18.9 ± 0.4 | 7.3 ± 0.5 | 9.0 ± 0.0 | 1.1/3 · 0.0/2 |
| *Fast-inaccurate typist Δ (adaptive − fixed)* | — | 0 | +0.29 | +0.09 | +0.1 | -2.1 | — | — |
| Uneven-key typist | adaptive | 2400 | 43.12 ± 3.24 (95% CI ±2.25) | 97.48 ± 1.52 (95% CI ±1.05) | 3.6 ± 0.5 | 6.8 ± 0.9 | 9.0 ± 0.0 | 1.4/3 · 0.3/2 |
| Uneven-key typist | fixed | 2400 | 43.53 ± 3.66 (95% CI ±2.54) | 97.48 ± 1.52 (95% CI ±1.05) | 3.6 ± 0.5 | 8.1 ± 0.6 | 11.5 ± 4.6 | 1.8/3 · 0.5/2 |
| *Uneven-key typist Δ (adaptive − fixed)* | — | 0 | -0.41 | +0.00 | +0.0 | -1.4 | — | — |

### Disjoint tuning profile calibration (`npm run simulate -- --profile-set=tuning`)

| Profile | Policy | Chars Practiced | Held-out Net WPM (mean ± sd, 95% CI) | Held-out Raw Acc % (mean ± sd, 95% CI) | Weak Keys Left | Mastered Keys | Unlocked Keys | Courses (Foundations / Fluency) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tuning balanced | adaptive | 2400 | 33.48 ± 2.28 (95% CI ±1.58) | 96.22 ± 1.85 (95% CI ±1.28) | 17.3 ± 0.7 | 7.4 ± 1.2 | 12.8 ± 5.2 | 1.6/3 · 0.6/2 |
| Tuning balanced | fixed | 2400 | 36.01 ± 3.26 (95% CI ±2.26) | 96.94 ± 1.95 (95% CI ±1.35) | 16.8 ± 0.7 | 8.8 ± 0.7 | 17.8 ± 3.5 | 1.9/3 · 0.9/2 |
| *Tuning balanced Δ (adaptive − fixed)* | — | 0 | -2.53 | -0.72 | +0.5 | -1.4 | — | — |
| Tuning erratic | adaptive | 2400 | 33.37 ± 3.29 (95% CI ±2.28) | 94.50 ± 1.62 (95% CI ±1.12) | 19.0 ± 0.0 | 6.4 ± 0.7 | 8.8 ± 0.7 | 1.0/3 · 0.0/2 |
| Tuning erratic | fixed | 2400 | 33.66 ± 3.28 (95% CI ±2.27) | 94.50 ± 1.62 (95% CI ±1.12) | 18.6 ± 0.5 | 7.1 ± 0.4 | 9.0 ± 0.0 | 1.1/3 · 0.1/2 |
| *Tuning erratic Δ (adaptive − fixed)* | — | 0 | -0.29 | +0.00 | +0.4 | -0.8 | — | — |

### Observations, trade-offs & uncertainty

- **Exact budget parity:** Both policies practice exactly `2400` characters across `24` sessions (`Δ Chars = 0`) on every profile and seed, removing passage-length confounding.
- **Within-noise held-out speed/accuracy differences:** Across all four reporting profiles, held-out Net WPM deltas (`-0.41` to `+0.29` WPM) and Raw Accuracy deltas (`+0.00%` to `+0.09%`) fall well inside the 95% confidence intervals (`±0.88` to `±2.87` WPM, `±0.79%` to `±1.37%` accuracy), confirming that the neutral typist model does not artificially reward adaptation.
- **Spaced-review vs unlock progression trade-off:** Under equal character budgets, `adaptive` allocates every third due-review session to spaced-review drills and concentrates characters on weak/due keys rather than spreading exposures evenly across all unlocked keys. Over 24 sessions, `fixed` therefore reaches slightly more mastered keys (`+0.8` to `+2.1` on reporting profiles; `+1.4` and `17.8 ± 3.5` vs `12.8 ± 5.2` unlocked keys on `Tuning balanced`). This is a real scheduling trade-off to calibrate with human pilot feedback rather than hiding with biased simulation constants.

## 4. Consented volunteer usability pilot protocol & status

**Pilot execution status:** Not yet executed in this automated engineering session (0 human participants recorded). No synthetic or fabricated human results are reported.

### Planned protocol (SRS §15 & §10.4 privacy rules)

| Item | Agreed guideline |
| --- | --- |
| Sample & recruitment | 5–10 consented classmates/volunteers (non-coercive, opt-in) using desktop browsers with physical English QWERTY keyboards |
| Duration | 5–7 days, 10–15 minutes/day, plus one baseline and one closing held-out timed check |
| Safe data handling | Pseudonymous pilot IDs (`pilot-01`..`pilot-10`); never publish raw keystroke logs, emails, or real names in reports; delete pilot accounts on request or at study close per SRS §10.4 |
| Recorded outputs | Usability observations (clarity of recommendation reasons, RTL/LTR & Light/Dark ergonomics, focus/pause recovery), completion rates, and descriptive pre/post metrics with explicit sample-size and non-randomization limits |
| Claims boundary | Report as small-sample usability and observational evidence only; do not claim statistical proof of general human learning gains |
