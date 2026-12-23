# Game State Integrity

## Status

Draft. Priority: P1 for FR-001 and FR-002. P2 for the other requirements. Created: 2026-12-23.

## Context

`game_states.state` is a `jsonb` column. The games store custom strings, JSON strings, and objects in this column. `getGameState<T>()` casts the result to `T` without a check.

### Evidence

These results come from a local production build on 2026-12-23.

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

## Open Questions

- [NEEDS CLARIFICATION: Does a restart of an unfinished Wordle game count as a loss?] Recommendation: count a loss only if the player made one or more guesses.
- [NEEDS CLARIFICATION: Can we rebuild lost statistics from `game_results`?] The table has wins and losses, but it has no guess count. Recommendation: rebuild played, won, and streak values. Start the guess distribution at zero.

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
