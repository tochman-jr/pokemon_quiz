# Tasks: Security and Functional Audit Remediation

**Input**: Design documents from `/specs/001-security-functional-audit/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/realtime.md

**Tests**: Included, because FR-018 and constitution principle IV require them.

**Organization**: Grouped by user story. Finding IDs (S1, F1...) refer to research.md.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no unfinished dependencies)
- **[Story]**: User story in spec.md

## Phase 1: Setup

- [x] T001 Run `npm audit fix` without `--force`, and add `vitest`, `jsdom`, `@testing-library/react` and a `test` script, in package.json and package-lock.json (S6, F18)
- [x] T002 Configure Vitest with jsdom for tests/ in vite.config.js
- [x] T003 [P] Delete src/main.ts, src/components/multiplayer/TvView.jsx and src/hooks/useTvView.js (F24)

---

## Phase 2: Foundational (Blocking Prerequisites)

- [x] T004 Put the Silosis URL and publishable key in an untracked .env.local; the owner adds a secret key there from the Supabase dashboard (F1)
- [x] T005 Stop tracking .env with `git rm --cached`, and ignore `.env` and `.env.*` except `.env.example` in .gitignore (S8)
- [x] T006 Read `VITE_SUPABASE_PUBLISHABLE_KEY` instead of the anon key in src/lib/supabase.js, .env.example and .github/workflows/deploy.yml (D2)
- [x] T007 Owner: turn on anonymous sign-in and raise its hourly limit in the Silosis dashboard; add supabase/config.toml for the function only, and do not push it (D2, D6)

**Checkpoint**: Tests run, and the app reaches Silosis.

---

## Phase 3: User Story 1 - Content is available and protected (Priority: P1) 🎯 MVP

**Goal**: Genuine content loads, and visitors cannot change it.

**Independent Test**: The content checks in quickstart step 4, and one solo round.

- [x] T008 [US1] Rewrite supabase/migrations/20260307000000_create_pokemons_table.sql (now 20261216142208_create_quiz_pokemons.sql), which has no live database to preserve: create `quiz_pokemons`, rename it in src/hooks/, src/components/FloatingSilhouettes.jsx and scripts/, remove the four anonymous write policies, limit the bucket to PNG with a size limit, and enforce data-model.md `Pokemon.number`, `Pokemon.name` and `Pokemon.image_url` (S1, FR-002)
- [x] T009 [P] [US1] Read the URL and secret key from .env.local, and upload images under random file names, in scripts/import-pokemon.js, which replaces the three earlier scripts (FR-003, FR-020)
- [x] T010 [P] [US1] Document the new setup and both key types in README.md and ARCHITECTURE.md
- [x] T011 [US1] Apply the migration to Silosis, run the imports, and verify anonymous writes are refused as in quickstart.md step 4
- [x] T012 [US1] Show content load failures in src/components/multiplayer/TvHostView.jsx and the multiplayer part of src/App.jsx (FR-001)

**Checkpoint**: Solo works, and content is read-only.

---

> Built simpler than planned: rules and actions share supabase/functions/_shared/game.js, tested in
> tests/game.test.js and tests/useMultiplayer.test.jsx. The migration is 20261216150315_create_quiz_game_tables.sql.

## Phase 4: User Story 2 - Fair games that finish (Priority: P1)

**Goal**: Supabase judges every answer, and all clients show the same state.

**Independent Test**: The game rule tests pass, and a two-player game finishes with identical scores.

- [x] T013 [P] [US2] Write failing tests for points, first place, deadlines, late and repeated answers, all-answered close and totals, carrying over audit tests 4-9 and 17, in tests/gameRules.test.js
- [x] T014 [US2] Add supabase/migrations/20261216150315_create_game_tables.sql with the `quiz_` tables and rules in data-model.md: `Room.code`, `Room.status`, `Room.mode`, `Room.generation`, `Room.question_count`, `Room.game_number`, `Room.question_index`, `Player.name`, `Player.is_playing`, `Question.index`, `Question.options`, `Question.winner_id`, `Answer.text` and `Answer.points`; enable row security with no visitor policies, and add the one Realtime read policy in contracts/realtime.md
- [x] T015 [P] [US2] Move src/lib/fuzzyMatch.js to supabase/functions/_shared/fuzzyMatch.js, and update its import in src/hooks/useQuiz.js and src/hooks/useMultiplayer.js
- [x] T016 [US2] Implement the game rules as plain functions in supabase/functions/_shared/gameRules.js, using data-model.md `Question.reveals_at` and `Question.closes_at` (F6, F8, FR-004, FR-006)
- [x] T017 [US2] Implement the `create`, `join`, `state`, `start`, `answer`, `reveal` and `advance` actions and the state broadcast from contracts/realtime.md in supabase/functions/quiz-game/index.js; use the database's unique keys and conditional updates so concurrent answers have one winner (F9, F10, F11, F12, FR-005, FR-010, FR-020)
- [x] T018 [US2] Rewrite src/hooks/useMultiplayer.js to sign in anonymously, call the function, subscribe to the private channel, replace its state from each newer update, and call `advance` at the deadline (F5, FR-007)
- [x] T019 [US2] Use player ids for keys and "is this me" checks, and read names only when present, in src/components/multiplayer/MultiplayerGame.jsx, MultiplayerLobby.jsx, MultiplayerResults.jsx and TvHostView.jsx
- [x] T020 [US2] Deploy the migration and function to Silosis, and play a two-player game

**Checkpoint**: Scores and winners agree on every client.

---

## Phase 5: User Story 3 - Rooms survive hostile messages (Priority: P1)

**Goal**: Forged and malformed requests have no effect.

**Independent Test**: The hostile request tests pass, and the Realtime checks in quickstart step 4.

- [x] T021 [P] [US3] Write tests for missing, wrong-type and out-of-range fields in every action, and for host-only actions by others, carrying over audit tests 11-14, in tests/gameRequests.test.js
- [x] T022 [US3] Validate every request, take the user only from the session, and allow `start`, `reveal` and `end` to the host only, in supabase/functions/quiz-game/index.js (S2, S3, S4, S5, FR-008, FR-009)
- [x] T023 [US3] Generate `Room.code` with `crypto.getRandomValues`, and limit how many rooms one user can create per hour, in supabase/functions/quiz-game/index.js (S7)
- [x] T024 [P] [US3] Add an error boundary with a reload button around the routes in src/main.jsx (S2)
- [x] T025 [US3] Verify against the deployed project that a client can neither broadcast to a room, read another room nor read `quiz_questions`, as in specs/001-security-functional-audit/quickstart.md step 4

**Checkpoint**: One participant can no longer take down a game.

---

## Phase 6: User Story 4 - Replay and leave (Priority: P2)

**Goal**: Consecutive games and leaving work without a reload.

**Independent Test**: Quickstart step 5.

- [x] T026 [P] [US4] Write tests for replay with another count and generation, carrying over audit tests 1-3 and 18, in tests/replay.test.js
- [x] T027 [US4] Make `start` draw from the full pool and increase data-model.md `Room.game_number`, and add `leave` and `end`, in supabase/functions/quiz-game/index.js (F2, F3, F4, F22, FR-011)
- [x] T028 [US4] Add a leave button to every multiplayer screen, which also clears local state, in src/App.jsx, src/hooks/useMultiplayer.js and src/components/multiplayer/ (F7, FR-012)
- [x] T029 [US4] Enforce the 20-player limit and unknown codes in supabase/functions/quiz-game/index.js, and show these and connection errors in src/App.jsx (F13, F14, FR-013)
- [x] T030 [US4] Add the generation selector to setup and lobby in src/components/multiplayer/TvHostView.jsx (F17, FR-014)

---

## Phase 7: User Story 5 - Predictable solo rounds (Priority: P3)

**Goal**: No skipped questions, hidden feedback or false matches.

**Independent Test**: The solo and 251-name tests pass.

- [x] T031 [P] [US5] Write a test that no name is accepted for another, except the Nidoran pair, in tests/fuzzyMatch.test.js
- [x] T032 [US5] Reject typed answers that exactly match another known name, and compare choices exactly, in supabase/functions/_shared/fuzzyMatch.js, src/hooks/useQuiz.js and supabase/functions/quiz-game/index.js (F15, FR-016)
- [x] T033 [P] [US5] Carry over audit tests 15 and 16 to tests/useQuiz.test.jsx
- [x] T034 [US5] Keep one question timer, clear it on exit and new round, and complete the round after the last feedback, in src/hooks/useQuiz.js (F20, F21, FR-015)
- [x] T035 [US5] Show "New personal best" only when the previous best is beaten, in src/hooks/useQuiz.js and src/App.jsx (F23)

---

## Phase 8: Polish & Cross-Cutting Concerns

- [x] T036 [P] Prefix sound paths with `import.meta.env.BASE_URL` in src/App.jsx and src/lib/sounds.js (F19, FR-017)
- [x] T037 Run on `master`, and add `npm test` and `npm audit --omit=dev --audit-level=high` before the build, in .github/workflows/deploy.yml (F16, F18, FR-018)
- [x] T038 Remove `serve` and the `start` script from package.json, and delete Procfile (FR-019)
- [x] T039 Owner: enable GitHub Pages, and add the URL and publishable key as repository secrets for .github/workflows/deploy.yml
- [x] T040 Describe the Supabase game flow, and record the remaining part of S9, in ARCHITECTURE.md
- [x] T041 Run every step in specs/001-security-functional-audit/quickstart.md against the live backend, with separate browser sessions as the TV and phones
- [x] T042 Owner: repeat steps 5-7 of specs/001-security-functional-audit/quickstart.md with a real TV and real phones

---

## Dependencies & Execution Order

- Setup comes first. The owner's part of T004 blocks T011, T020, T025 and T041; T007 blocks T020. Other code can start without them.
- US1 comes before US2, because games draw from its content.
- US2 comes before US3 and US4, which extend the same function. Edits to that function run in sequence.
- US5 is independent, except that T032 follows T015 and T017.

## Parallel Example

```text
After T001 and T002:
- US1: T009 and T010, after T008
- US2: T013 and T015
- US5: T031 and T033, then T034
```

## Implementation Strategy

1. **MVP**: Setup, Foundational and US1 give a safe, working solo quiz.
2. **Multiplayer**: US2 and US3 together, then US4. Do not promote multiplayer before US3.
3. **Finish**: US5 and Polish.

## Phase 9: Convergence

- [x] T043 CRITICAL: Justify the Edge Function's `jose` and `postgres` dependencies in the Complexity Tracking table of plan.md per Constitution V (contradicts)
- [x] T044 Stop returning the Pokémon's name with an answer, and show feedback without it until the question closes, in supabase/functions/_shared/game.js, src/hooks/useMultiplayer.js and src/components/FeedbackMessage.jsx per FR-020 (contradicts)
- [x] T045 Show when the live connection to a room fails or drops, until it is back, in src/hooks/useMultiplayer.js per FR-013 (partial)
- [x] T046 Give a joining player a distinct display name when another active player has the same one, in supabase/functions/_shared/game.js per FR-010 (partial)
- [x] T047 Record the remaining part of S9 and correct the outdated component descriptions in ARCHITECTURE.md per T040 (partial)
- [x] T048 Test all 251 names against each other in tests/fuzzyMatch.test.js per SC-006 (partial)
- [x] T049 Record party mode's entry on the start page in spec.md, as requested by the owner, per US2 (unrequested)
- [x] T050 Deploy the updated `quiz-game` function and site, then check T044-T046 against the live backend, per FR-010 and FR-020 (partial)
