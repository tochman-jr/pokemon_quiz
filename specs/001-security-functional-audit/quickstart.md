# Quickstart: Validating the Remediation

## Reproduce the audit (before any fix)

From the repository root, after `npm ci`:

```bash
npm install --no-save vitest jsdom @testing-library/react
npx vitest run --environment jsdom --globals specs/001-security-functional-audit/evidence
```

Expected at commit `fa3fb63`: 18 failed, 2 passed. No backend is needed.

## After the fixes

1. `npm test`: all pass, including the scenarios carried over from the audit.
2. `npm audit --omit=dev`: 0 vulnerabilities.
3. `npm run build`: succeeds.
4. Before launch, with the publishable key, attempt an insert and update on `quiz_pokemons`, an upload to
   `pokemon-images`, a read of `quiz_questions`, and a broadcast to a room. Each is refused or has no effect.
5. On one TV (`/#/board`) and two phones, play 5 Gen 1 questions, replay 20 Gen 2 questions, then
   leave. Scores match everywhere and no reload is needed.
6. Join mid-game from a third phone: the next question matches the TV.
7. Turn off the host's network during a game: the game continues to the results.
8. Open Sector 66: players and scores load as before.
