# Research: Audit Findings and Decisions

**Audited**: commit `fa3fb63`, 2026-12-16

## How findings were verified

- **Test**: fails in [evidence/audit.test.jsx](./evidence/audit.test.jsx). Tests state the expected
  behaviour and run the real hooks against an in-memory stand-in for Supabase Realtime. They show
  what the client code allows, not how a live server behaves. 18 of 20 fail; test numbers are cited below.
- **Run**: observed from a command (build, npm audit, DNS, GitHub).
- **Read**: established from the code only.

**Not covered**: live database policies and real Realtime behaviour (the backend does not exist),
real devices, accessibility, load, and the image processing script's output.

## Security findings

| ID | Severity | Finding | Where | Evidence |
|----|----------|---------|-------|----------|
| S1 | Critical | Anonymous visitors may insert and update every Pokémon row, and upload or overwrite any file in the public image bucket. The anon key is in the browser bundle, so anyone could deface the quiz or host files there. Not exploitable while the backend is gone; returns when the migration is applied. | `supabase/migrations/20260307000000_create_pokemons_table.sql:17-18,30-36` | Read |
| S2 | High | One presence entry without a `name` crashes the TV host screen to a blank page. There is no error boundary. | `TvHostView.jsx:259` | Test 14 |
| S3 | High | Any participant can end the game for the host. | `useMultiplayer.js:306-321` | Test 11 |
| S4 | High | Any participant can award any player any score. Clients judge and report their own points. | `useMultiplayer.js:274-284,443-465` | Test 12 |
| S5 | High | Any participant can make other players load an image from any URL, exposing their IP address or showing offensive content. | `useMultiplayer.js:221-271` | Test 13 |
| S6 | Medium | 32 dependency advisories: 8 in production packages (1 critical, 7 high). They come through `serve`, `ws` and `react-router`. The listed React Router issues are mainly server-side, and this is a client-only app, so real exposure is lower than the labels suggest. | `package-lock.json` | Run |
| S7 | Low | Room codes use `Math.random()`, which is predictable. | `useMultiplayer.js:106-107` | Read |
| S8 | Low | `.env` is committed to a public repository. The key's role is `anon`, which is public by design, so no secret leaked. The risk is that a private key is added there later. | `.env`, `.gitignore` | Run |
| S9 | Info | The answer reaches every browser before it is revealed, so players can cheat with developer tools. | `useMultiplayer.js:193` | Read |

No cross-site scripting was found: React escapes player text, and there is no `dangerouslySetInnerHTML`.

## Functional findings

| ID | Severity | Finding | Where | Evidence |
|----|----------|---------|-------|----------|
| F1 | Critical | The Supabase host in `.env` does not exist (NXDOMAIN), and the project is not in the connected account. No mode can load questions with this configuration. | `.env` | Run |
| F2 | High | Replay draws only from the previous game's questions: 20 requested after a 5-question game gives 5. | `useMultiplayer.js:399,418` | Test 1 |
| F3 | High | Replaying multiple choice with another generation throws, because the pool is empty. | `useMultiplayer.js:399-414` | Test 2 |
| F4 | High | Scores carry over into the next game. | `useMultiplayer.js:395-435` | Test 3 |
| F5 | High | Someone joining mid-game sees a different Pokémon from everyone else. | `useMultiplayer.js:249-255` | Test 4 |
| F6 | High | If nobody answers correctly, the game waits forever unless the host skips. If the host is gone, it never ends. | `useMultiplayer.js:475-486` | Test 7 |
| F7 | High | After "Menu" on the results screen, Multiplayer reopens the old results. There is no leave button in the lobby, or in the game for non-hosts. Reloading is the only way out. | `App.jsx:252` | Test 19 |
| F8 | Medium | Each later correct answer replaces "answered first". | `useMultiplayer.js:276-277` | Test 5 |
| F9 | Medium | A player's own correct answer is missing from their own history; a winning host sees "No one got it". | `useMultiplayer.js:445-474` | Test 6 |
| F10 | Medium | A late answer to a skipped question also skips the next one. | `useMultiplayer.js:289-294` | Test 9 |
| F11 | Medium | Scores are doubled on other screens when the presence update arrives before the broadcast. | `useMultiplayer.js:278-284,458-465` | Test 8 |
| F12 | Medium | Two players with the same name are indistinguishable, and both receive the points. | `useMultiplayer.js:209-211,280` | Test 17 |
| F13 | Medium | Connection failures are ignored, and the "Room is full" message is never rendered. Joining a nonexistent room shows an empty lobby. | `useMultiplayer.js:323-337`, `App.jsx` | Read |
| F14 | Medium | The 20-player cap probably does not work live: it is checked on subscribe, likely before presence has arrived. Test 10 passes only because the stand-in delivers presence at once. | `useMultiplayer.js:326` | Read, unconfirmed |
| F15 | Medium | 53 ordered pairs of different Pokémon are accepted as misspellings, such as Pidgeot for Pidgeotto. Multiple choice uses the same matching, so a wrong button can score. | `fuzzyMatch.js:54-61` | Run |
| F16 | Medium | The deploy workflow runs on `main`, but the default branch is `master`. No runs were listed, and GitHub Pages is not enabled. | `.github/workflows/deploy.yml:5` | Run |
| F17 | Medium | The TV host has no generation choice and always plays Gen 1. | `TvHostView.jsx:94,189` | Read |
| F18 | Medium | There are no automated tests or pre-deploy checks. | `package.json` | Read |
| F19 | Low | Sounds use root paths, so they would fail under the `/pokemon_quiz/` base in the deploy workflow. | `App.jsx:47`, `sounds.js:45,56` | Read |
| F20 | Low | Solo: restarting within two seconds of an answer skips the new first question. | `useQuiz.js:200-202,218-220` | Test 15 |
| F21 | Low | Solo: the summary replaces feedback for the last answer. | `useQuiz.js:243-252` | Test 16 |
| F22 | Low | Non-host round history includes the previous game. | `useMultiplayer.js:228-240` | Test 18 |
| F23 | Low | Equalling the best solo score shows "New personal best". | `App.jsx:265` | Read |
| F24 | Low | Unused code: `main.ts` (with broken imports), `TvView.jsx` and `useTvView.js`, 595 lines together. | `src/` | Run |

## Decisions

### D1. Supabase runs the game

- **Decision**: One Edge Function, `quiz-game`, owns all room and scoring changes. It stores state in Postgres
  and broadcasts the complete state on a private Realtime channel that clients can only read.
- **Rationale**: The owner wants no backend to deploy. This fixes S2-S5 and F2-F14 at the root, and keeps
  the name out of the browser until the question closes (S9, mostly). The game survives losing the host.
- **Alternatives considered**: Making the host's browser the judge (the first version of this plan) needs no
  function, but a participant could still pose as the host, and the game dies with the host's tab.
- **Limits**: Functions cannot run permanent timers: a worker lives at most 400 seconds on paid plans.
  Deadlines are therefore stored in the database, and clients request the next question.
  Each answer is a network request, so "first" means first to reach the server.

### D2. Identity, keys and content writes

- **Decision**: Players use Supabase anonymous sign-in. The browser uses the publishable key. Import
  scripts use a secret key from an untracked `.env.local`. Drop all anonymous write policies.
- **Rationale**: Private channels require signed-in users, and anonymous sign-in asks players for nothing.
  The legacy `anon` and `service_role` keys work only until the end of 2026, so new work must not use them.
- **Alternatives considered**: Homemade player tokens, which private channels do not accept.
- **Limits**: Anonymous sign-in allows 30 new users per hour per IP address by default. A party on one
  network could reach that, so raise it. Old anonymous users are not cleaned up automatically.

### D3. Answer matching

- **Decision**: Multiple choice compares exactly. Typed answers are rejected when they exactly match
  another known name; "Nidoran" still matches both forms.
- **Rationale**: Keeps typo tolerance and removes the false matches.
- **Alternatives considered**: Stricter edit distance, which would also reject genuine typos.

### D4. Test tooling

- **Decision**: Add `vitest`, `jsdom` and `@testing-library/react` as development dependencies.
- **Rationale**: Vitest reuses the Vite setup, and the audit tests already run on it.
- **Alternatives considered**: Node's test runner cannot render the hooks without extra tooling.

### D5. Dependencies

- **Decision**: Run `npm audit fix` without `--force`.
- **Rationale**: Tried in a copy: production advisories fell from 8 to 0 and the build passed.
  14 remain in development packages.
- **Alternatives considered**: `--force` upgrades Puppeteer across a major version; do that separately.

### D6. Silosis is the Supabase project

- **Decision**: Use the existing Silosis project (`hyfybqazjjoyyoiqleqy`, `eu-north-1`), shared with the owner's
  game Sector 66. Owner's choice; restored on 2026-12-16.
- **Review after restoring**: Two tables, `public.players` and `public.scores`, holding 33 players and 29 scores from two games (`sector66` and `silosis`). No storage
  buckets, Edge Functions, recorded migrations or users.
- **Anonymous sign-in**: Adds no access to Sector 66. Its policies already apply to everyone, signed in or not.
- **Sharing rules**: Every quiz table and the function start with `quiz_` or `quiz-`, because `players` is taken.
  Never change or drop a Sector 66 object. Never run `supabase config push`, which would overwrite settings
  for both games, or `supabase db reset` against this project. Apply each migration file on its own.
- **Alternatives considered**: A dedicated project gives full isolation at a similar cost.
- **Seen in Sector 66, outside this audit's scope**: anyone can update any row in `players` and insert any row
  in `scores`, so names and high scores can be forged. Anyone can also read every player's device name and
  installation ID. Nothing was changed.

### D7. Frontend hosting

- **Decision**: Static files on GitHub Pages, using the existing workflow. Remove `serve` and `Procfile`.
- **Rationale**: Edge Functions serve HTML only with a custom domain. Removing `serve` also removes most
  of the production advisories in S6.
- **Alternatives considered**: Any other static host works equally well.

### D8. Testing without Docker

- **Decision**: Keep the rules as plain functions in `supabase/functions/_shared/` and test them with Vitest.
  Test access rules and the deployed function against Silosis before launch.
- **Rationale**: The local Supabase stack needs Docker, which was not found on this machine.
- **Alternatives considered**: Install Docker and run everything locally.

Sources for D1, D2, D6 and D7, read 2026-12-16: Supabase guides on Realtime Authorization, Broadcast, Anonymous
Sign-Ins, Edge Function limits, publishable and secret API keys, the billing FAQ and project pausing.
