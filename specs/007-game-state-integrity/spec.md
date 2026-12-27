# Game State Integrity

## Status

Complete. Validated: 2026-12-24. FR-001 to FR-012 are implemented. Priority: P1 for FR-001 and FR-002. P2 for the other requirements. Created: 2026-12-23.

## Context

`game_states.state` is a `jsonb` column. The games store custom strings, JSON strings, and objects in this column. `getGameState<T>()` casts the result to `T` without a check.

### Evidence

These results come from a local production build on 2026-12-23, before the changes for FR-001 and FR-002.

- **Wordle statistics do not persist.** After three `restart` actions, the page still showed zero games. `serializeStats()` stores a JSON string. Drizzle parses a JSON-like string again when it reads the column, and thus returns an object. `parseStats()` calls `JSON.parse()` on that object, fails, and returns the default values. Impossible Wordle uses the same pattern.
- **Players can continue after the last guess.** Wordle accepted eight guesses. After six guesses the page shows the answer, and the player can then enter it. The code records a win in `game_results`, but the statistics record a loss.
- **A completed game can cause an error.** A `backspace` action after the sixth guess returns HTTP 500.
- **A key can corrupt the saved game.** The `update` action accepts a key of any length. The save format uses `-` and spaces as separators. The key `-xxxxx xxxxx` changed the saved results.
- **A restart always counts as a loss.** An unfinished or empty game also adds a result row and resets the streak.
- **Saved games depend on the word list order.** Wordle stores the index of the answer. A new word list can change the answer of an active game.
- **Concurrent requests can lose data.** The statistics and Queens leaderboard use a read, a change, and a write without a transaction.
- **The Queens leaderboard has no limit.** Each completed game adds an item to one JSON value.
- **Pinpoint games disappear after a restart.** Pinpoint keeps its games in process memory.

## User Scenarios

### Scenario 1: Keep statistics

As a player, I see correct statistics after I finish a game, reload the page, or start a new game.

### Scenario 2: Obey the game rules

As a player, I cannot make more guesses than the rules permit. A finished game does not change.

### Scenario 3: Continue after a release

As a player, I can continue an active game after a deployment or a word list update.

## Requirements

- **FR-001**: Statistics must persist for Wordle and Impossible Wordle. Statistics code must operate on objects, not on JSON strings.
- **FR-002**: The server must reject a guess or key after a Wordle game ends.
- **FR-003**: Each game must have a versioned state schema. The store must parse and validate the state when it reads and writes it.
- **FR-004**: The store must return a typed "invalid state" result. A game must then start a new board and must not return HTTP 500.
- **FR-005**: The Wordle `update` action must accept only `backspace` or one permitted character.
- **FR-006**: Wordle must store the answer on the server, not a word list index.
- **FR-007**: A restart must record a result only one time for each game. The interface and result table must use the same win rule.
- **FR-008**: A completion must update the state, statistics, and result row in one transaction.
- **FR-009**: `game_results` must be the source for statistics that it can supply. Do not store the same total in two places.
- **FR-010**: The Queens server must verify the submitted board before it records a win. The app can trust the client time, but it must check the range.
- **FR-011**: The migration must read existing states. Unreadable states must fail safely.
- **FR-012**: Active Pinpoint games must survive a process restart. The answer must stay on the server until the game ends.

## Decisions

- **Decision (2026-12-24)**: A restart of an unfinished Wordle game counts as a loss only if the player made one or more guesses. The recommendation was adopted. The maintainer confirms it in the review of the pull request.
- **Decision (2026-12-24)**: The played, won, and streak values come from `game_results`. The guess distribution starts at zero. The recommendation was adopted. The maintainer confirms it in the review of the pull request.

## Design

- **Store**: `src/lib/server/games/store.ts` reads, checks, and writes the states. Each game has its own schema: `state.ts` in the folder of its route, or `game-store.ts` for Pinpoint. The stored object has a `version`. `readState()` returns `valid`, `none`, or `invalid`. An invalid state stays in the table until the game writes a new state.
- **Transactions**: `playerTransaction()` does one player request in one transaction, and locks the row of the user first. The lock also operates if the player has no saved game, and it protects the daily streak.
- **One result for each game**: Each state has a UUID. This UUID is also the primary key of the result, so no new unique key is necessary. Equal results from before this change stay in the table.
- **Statistics**: `src/lib/server/games/results.ts` calculates all totals from `game_results`. The new column `guess_count` can be null. It is null for old results and for games without guesses.
- **Migrations**: `0005` adds the column. `0006` deletes the rows with a second copy of the totals (`wordle-stats`, `wordle-impossible-stats`, `wordle-impossible-lastrec`, and `queens-leaderboard`). It also puts `queens-meta` and the Queens board in one row.
- **Old states**: The app converts an old state when it reads it for the first time, because the Wordle index needs the word list. The answer is then fixed. If the old patterns do not agree with the word at the index, the word list changed after the guesses, and the player gets a new board.
- **Queens**: The regions identify the puzzle. The server accepts a win only for the puzzle from the start of the game, if the board obeys all rules and the time is in the range of the column. The browser generates the puzzle and measures the time. Thus, the server cannot prove that the puzzle is random, that a person solved it, or that the time is correct.
- **Pinpoint**: The game is a row in `game_states`. The deletion of a user thus deletes it. It expires after 24 hours, as before. The retention task deletes expired games before it selects the inactive users. The progress of a generation stays in memory.

### Known Limits

- Old Queens boards of size 11 and 12 start again. The old format did not separate the regions 10 and 11, and the old version also loaded these boards incorrectly.
- Old losses from a restart without a guess stay in `game_results`. The table does not show the difference.
- An old Impossible Wordle win that the player did not see before the update has no result.
- A version from before migration `0005` cannot read the new states. See "Rollback" in `README.md`.

## Non-Goals

- Do not merge the rules of different games into one state machine.
- Do not add a public leaderboard.
- Do not prevent all cheating in client-side games.

## Acceptance Criteria

- An integration test uses the real `node-postgres` or PGlite driver, plays two games, and reads the correct totals. This test fails on the current code.
- A test submits a seventh Wordle guess. The server returns 400, and the state does not change.
- Tests cover `backspace` after completion, a long key, and a key with a separator.
- Two simultaneous completion requests create one result.
- Tests load each old state format and an invalid state for each game.
- A test changes the word list during an active game. The answer does not change.

## Validation

Validated on 2026-12-24. The integration tests use PGlite. A temporary script also applied all migrations of this version to the schema of `main` with old data on PostgreSQL 15. The e2e tests use `node-postgres` with a PGlite server.

| Acceptance criterion                                                                | Result | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Two games give the correct totals with a real driver                                | Met    | `test/wordle-actions.integration.spec.ts` plays two games of Wordle and two of Impossible Wordle. `test-e2e/wordle.spec.ts` plays three games of Wordle with `node-postgres`.                                                                                                                                                                                                                                                                                                                                                  |
| A seventh Wordle guess gives 400, and the state does not change                     | Met    | `test/wordle-actions.integration.spec.ts` sends a guess, a letter, and `backspace` after a lost game and after a won game.                                                                                                                                                                                                                                                                                                                                                                                                     |
| Tests cover `backspace` after completion, a long key, and a key with a separator    | Met    | The same file sends seven incorrect keys, and a letter for a full row. The state does not change.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Two simultaneous completion requests create one result                              | Met    | `test/wordle-actions.integration.spec.ts` and `test/games-api.integration.spec.ts` send two requests at the same time. PGlite has one connection, so its transactions run one after the other. `test/game-store.integration.spec.ts` shows that the primary key prevents a second result. A temporary script tested the row lock with the production build and PostgreSQL 15. In five rounds, it sent 12 guesses and then six restarts at the same time. In each round, the server accepted six guesses and stored one result. |
| Tests load each old state format and an invalid state for each game                 | Met    | `test/game-states.spec.ts` tests the formats. The integration tests load an old state and an invalid state for each game. Pinpoint has no old format, because its games were only in memory.                                                                                                                                                                                                                                                                                                                                   |
| A word list change does not change the answer of an active game                     | Met    | `test/wordle-actions.integration.spec.ts` changes the word list during a new game and during an old game after its first load.                                                                                                                                                                                                                                                                                                                                                                                                 |
| The migrations are safe for a database with data                                    | Met    | `test/data-lifecycle.integration.spec.ts` runs them on old rows, also with equal results.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Active Pinpoint games survive a process restart, and the answer stays on the server | Met    | `test/pinpoint.integration.spec.ts` loads the modules again and continues the game. It also checks the page data for the answer.                                                                                                                                                                                                                                                                                                                                                                                               |

### Open Work

- [x] **FR-001**: Statistics persist for Wordle and Impossible Wordle.
- [x] **FR-002**: Reject a guess or a key after a game ends. For Impossible Wordle, only a win ends the game. A tab that is not up to date then shows the end of the game (`test-e2e/wordle.spec.ts`).
- [x] **FR-003**: Add a versioned state schema for each game.
- [x] **FR-004**: Return a typed "invalid state" result, and start a new board.
- [x] **FR-005**: Accept only `backspace` or one permitted character in the Wordle `update` action.
- [x] **FR-006**: Store the Wordle answer, not a word list index.
- [x] **FR-007**: Record one result for each game, with one win rule.
- [x] **FR-008**: Update the state and the result row in one transaction. The statistics come from the result rows.
- [x] **FR-009**: Use `game_results` as the source for statistics.
- [x] **FR-010**: Verify the submitted Queens board and the time on the server.
- [x] **FR-011**: Read the old states, and fail safely.
- [x] **FR-012**: Keep active Pinpoint games after a process restart.
- [x] Verify the row lock with two connections to a PostgreSQL server.

These defects were found in a review and are corrected:

- [x] One mouse click on an empty Queens cell put a queen in the cell. It now puts a cross, as the instructions say. Undo now removes one click or one drag (`test/queens-controller.spec.ts`, `test-e2e/game-flow.spec.ts`).
- [x] The Spelwijze timer showed a negative time after a start, after a pause, and after a reload. It also stopped after a reload of an active game (`test/components/spelwijze-timer.spec.ts`).
- [x] A late save could open a completed Spelwijze or Queens game again. The server now returns 409 (`test/games-api.integration.spec.ts`).
