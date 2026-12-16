# Implementation Plan: Security and Functional Audit Remediation

**Branch**: `001-security-functional-audit` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-security-functional-audit/spec.md`

## Summary

Use the shared Silosis Supabase project, with read-only public content. Move multiplayer rules into one Edge Function that
stores state in Postgres and broadcasts it over a private Realtime channel. That resolves S2-S5 and F2-F14 in
[research.md](./research.md). Smaller fixes cover solo timing, matching and deployment. The owner runs no server.

## Technical Context

**Language/Version**: JavaScript (ES modules); Node.js 22 in CI, Deno in Edge Functions

**Primary Dependencies**: React 18, Vite 6, React Router 7, supabase-js 2, Framer Motion 11

**Backend**: Supabase Postgres, Storage, anonymous Auth, Realtime and one Edge Function

**Storage**: Supabase Postgres and Storage; `localStorage` for best scores

**Testing**: Vitest, jsdom, React Testing Library and an in-memory Postgres (decisions D4 and D8)

**Target Platform**: Current mobile and desktop browsers, and TV or projector browsers

**Project Type**: Static single-page web application with a managed backend

**Performance Goals**: Not set by the owner; no performance work is planned

**Constraints**: No self-run server; must not affect other contents of the Supabase project; works under a sub-path; legacy Supabase keys end with 2026

**Scale/Scope**: Up to 20 players per room, 251 Pokémon

## Constitution Check

Constitution 1.0.0, confirmed by the owner on 2026-12-16.

| Principle | Today | After this plan |
|-----------|-------|-----------------|
| I. Public client is untrusted | FAIL (S1) | PASS |
| II. Validate input at the server | FAIL (S2-S5) | PASS |
| III. One source of truth | FAIL (S4, F8-F11) | PASS |
| IV. Game rules are tested | FAIL (F18) | PASS |
| V. Simplicity | FAIL (F24) | PASS; additions justified below |
| VI. Supabase is the backend | PARTIAL (no server rules) | PASS |

Fixing the failures is the purpose of this plan, so they do not block it.

## Project Structure

### Documentation (this feature)

```text
specs/001-security-functional-audit/
├── spec.md
├── plan.md
├── research.md              # Audit findings and decisions
├── data-model.md
├── quickstart.md
├── contracts/realtime.md
├── evidence/audit.test.jsx  # Reproduces the findings
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── App.jsx
├── hooks/                   # useQuiz.js, useMultiplayer.js
├── lib/                     # sounds.js, supabase.js
└── components/multiplayer/
scripts/                     # Import scripts
supabase/
├── config.toml              # New
├── migrations/
└── functions/
    ├── _shared/             # New: fuzzyMatch.js (moved from src/lib), game.js
    └── quiz-game/index.ts   # New
tests/                       # New
.github/workflows/deploy.yml
```

**Structure Decision**: Keep the current layout. Add one Edge Function and a `tests/` directory. Answer matching
moves to `supabase/functions/_shared/`, where both the function and the solo quiz import it.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| An Edge Function and four tables | The owner wants Supabase to run the game; principles II and III | Judging in the host's browser allows impersonation and ends when the tab closes |
| `postgres` and `jose` in the Edge Function | Each request locks the room in one transaction (principle III); the function must verify ES256 sessions itself (principle II) | supabase-js cannot run a transaction; asking the Auth server adds a network call to every request |
| Three development dependencies for hook and component tests | Principle IV | Node's test runner cannot render React hooks alone |
| Three more for database tests (`@electric-sql/pglite`, `@electric-sql/pglite-socket`, `postgres`) | Principle IV: the rules are SQL, and access rules need a real Postgres | Mocking the database would not test either; Docker is not available |
