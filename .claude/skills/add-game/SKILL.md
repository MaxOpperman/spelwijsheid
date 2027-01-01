---
name: add-game
description: Checklist to add a game or solver to Spelwijsheid, or to add saved state, statistics, or results to an existing game. Use when a task adds a route under src/routes for a puzzle, or changes how a game saves progress.
---

# Add a game

Read a similar game first and copy its structure. Do not invent a new one.

| The new game                                    | Use as example                             |
| ----------------------------------------------- | ------------------------------------------ |
| Needs a secret answer or a word list            | `src/routes/wordle/` (form actions)        |
| Runs in the browser and saves through a request | `src/routes/queens/` + `api/games/queens/` |
| Uses AI to make puzzles                         | `src/routes/pinpoint/`                     |
| Is a solver without saved progress              | `src/routes/wordle-solver/`                |

The state store is under active change (spec 007). Before you write state code, read `specs/007-game-state-integrity/spec.md` and the current exports in `src/lib/server/`, and run `gh pr list` to find open pull requests for the same files.

## Steps

1. **Rules.** Put them in `game.ts` as plain TypeScript without Svelte or database imports. Write `test/<game>-game.spec.ts` first.
2. **Server.** Validate all input. Return `fail(400, …)` or status 400 for invalid input, never 500. Keep the answer on the server until the game ends. Reject moves after the end.
3. **State.** Use the shared functions for game state and results. Store objects, not JSON strings, because the column is `jsonb`. If the word list or progress depends on the language, use the locale in the key, as `getWordGameKey()` does.
4. **Result.** Record one result for each finished game. This also updates the play streak.
5. **Page.** Use runes and the components in `src/lib/components/`. Use the color tokens of `src/app.css`, not fixed colors. Check both themes, keyboard operation, and reduced motion.
6. **Text.** Add each key to all three locales in `src/lib/i18n/translations.ts`: `en-US`, `en-GB`, and `nl-NL`. A missing key shows the English text and gives no error.
7. **Dutch ĳ.** For word games, `nl-NL` lists can contain the digraph `ĳ` as one character. Test a word with it.
8. **Navigation.** Add the link to the Games or Solvers menu in `src/routes/Header.svelte`. If the path starts with the path of a different game, correct the `aria-current` conditions of both.
9. **Instructions.** Add `how-to-play/+page.svelte` and its `+page.ts`.
10. **Lists.** Add the game to the README, and add its routes to the path list in `test-e2e/global-styling.spec.ts`. If the game needs its own colors, read "Local Colors" in `specs/002-global-styling/spec.md`.

## Tests

- Rules: unit tests, with the end of the game and invalid moves.
- Server: an integration test with PGlite. Copy the setup of `test/wordle-actions.integration.spec.ts` (`createMigratedDb`, `createDbProxy`, a small mocked word list).
- Flow: an e2e test that plays, reloads the page, and sees the same board. Use the helpers in `test-e2e/helpers.ts`.

A new database column needs `pnpm run db:generate`. Do not edit an existing migration. A new column in `users` also needs a classification for privacy: see `src/lib/server/analytics-fields.ts`.

Then use the `verify-changes` skill.
