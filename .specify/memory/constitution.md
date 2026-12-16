# Pokémon Quiz Constitution

## Core Principles

### I. The Public Client Is Untrusted
Everything shipped to the browser, including the Supabase publishable key, is public. Anonymous
credentials MUST NOT be able to write to the database or storage. Privileged keys MUST NOT use
the `VITE_` prefix, which embeds a value in the bundle, and MUST NOT be committed.

### II. Validate Input at the Server
Every Edge Function MUST take the caller's identity from the verified session and validate the request
before acting. Clients MUST NOT send Realtime messages to each other. Bad input MUST NOT crash a screen.

### III. One Source of Truth per Game
The server MUST own question order, deadlines, winners, scores and game end. Clients, including the
host's, display that state and MUST NOT compute a competing version.

### IV. Game Rules Are Tested
Scoring, matching, round progression and replay MUST have automated tests. A bug fix MUST add a
test that fails without the fix.

### V. Simplicity
Prefer deletion, the platform and existing dependencies over new code. A new dependency or service
MUST be justified in the plan's Complexity Tracking table.

### VI. Supabase Is the Backend
Server features MUST use Supabase: Postgres, Auth, Storage, Realtime and Edge Functions. The project
MUST NOT need a server that the owner runs or maintains. The frontend MUST remain static files.

## Security Requirements

- Row Level Security MUST be enabled on every table, with no anonymous write policies.
- Production dependencies MUST have no known high or critical advisories at release, unless an
  exception with a reason is recorded in the plan.

## Development Workflow

- CI MUST run tests and a production build before deployment.
- The deployment workflow MUST target the repository's actual default branch.

## Governance

This constitution takes precedence over other project practices. Amendments are made by changing
this file with a stated reason and a version bump: MAJOR for removing or redefining a principle,
MINOR for adding one, PATCH for wording. Every plan MUST include a Constitution Check, and
reviewers MUST verify compliance.

**Version**: 1.0.0 | **Ratified**: 2026-12-16 | **Last Amended**: 2026-12-16
