# Server Structure and Tests

## Status

Complete. Priority: P2. Created: 2026-12-23. Updated: 2026-12-24. All requirements (FR-001 to FR-013) are implemented. See "Validation".

## Context

`AGENTS.md` requires 100% line, condition, branch, and function coverage. The repository does not measure coverage. Some server modules have more than one responsibility, and similar routes contain duplicate code.

### Evidence

- A temporary coverage run over `src/**/*.ts` showed 26.9% lines, 37.3% branches, and 27.5% functions. The provider could not parse some uncovered files, so the total for Svelte components is unknown. No test imports a Svelte component.
- `hooks.server.ts`, the Wordle modules, the Queens modules, and the Pinpoint modules have 0% coverage. The bugs in `007-game-state-integrity` are in uncovered code.
- `src/lib/server/user.ts` has 647 lines. It contains users, preferences, consent, device data, identity matching, game states, results, and streaks.
- `setDarkMode()`, `setLocale()`, `setFunctionalPreferences()`, and `updatePreferences()` are different names for one operation.
- The Wordle and Impossible Wordle routes have duplicate keyboard, grid, and page styles. They also have duplicate load and action steps.
- `api/games/queens` contains its game rules in one `switch` statement in the route.
- `src/lib/components/GameState.svelte`, `GameView.svelte`, and `WelcomeScreen.svelte` contain Spelwijze logic, but they are in the shared component folder.
- Five Svelte files use the older `export let` or `$:` syntax. The other files use runes.
- `hooks.server.ts` writes to the database for each request. With consent, one request makes many sequential queries.
- The e2e suite passed fully in two of four runs. Two tests failed one time each. `consent.spec.ts` starts to wait for a response after the click, and other tests can click before hydration.

## User Scenarios

### Scenario 1: Change one domain

As a developer, I can change consent logic without a change to the game storage module.

### Scenario 2: Refactor safely

As a developer, I get a failed test when a refactor changes game behavior.

### Scenario 3: Trust CI

As a maintainer, I know that a failed e2e test shows a real defect.

## Requirements

- **FR-001**: Add characterization tests before each refactor. A refactor must not change behavior without a requirement in a different specification.
- **FR-002**: Add the Vitest coverage provider and a `test:coverage` script. CI must publish the result.
- **FR-003**: CI must not permit a decrease in coverage. Increase the thresholds in steps until they are 100%, as `AGENTS.md` requires.
- **FR-004**: Divide `user.ts` into modules for users and sessions, preferences, consent, identity matching, and game storage. Dependencies between modules must go in one direction.
- **FR-005**: Keep one function for a preference update. Remove the duplicate functions.
- **FR-006**: Move the common Wordle server steps into one helper. The two games must keep separate rules, state, and statistics.
- **FR-007**: Give the two Wordle routes one shared letter grid and one shared keyboard component.
- **FR-008**: Routes must parse the request, call a domain function, and return the response. They must not contain game rules.
- **FR-009**: Move the Spelwijze components to the folder of their route.
- **FR-010**: Convert the older Svelte files to runes when a change already affects the file.
- **FR-011**: Write `lastSeen` at most one time in a fixed interval for each visitor. Capture analytics only for page navigations, not for each API request.
- **FR-012**: E2e tests must wait for hydration and must create a response waiter before the action. CI must run the e2e suite.
- **FR-013**: Add component tests for the keyboard and focus behavior in specifications 001 and 003.

## Dependencies

- Do the P1 work in specifications 004, 005, and 007 first. That work changes the same modules.
- The smallest useful first step is FR-002 and FR-012, because they protect the other work.

## Open Questions

- Does the 100% rule include Svelte markup and configuration files? Decision (2026-12-24): the recommendation is adopted. The rule applies to TypeScript logic in `src/`. Component and e2e tests cover markup. The maintainer confirms this decision in the pull request review.

## Non-Goals

- Do not replace SvelteKit, Drizzle, Vitest, or Playwright.
- Do not add a dependency injection framework.
- Do not change the user interface.

## Acceptance Criteria

- `pnpm test:coverage` runs in CI and obeys the current threshold.
- Each server module has one responsibility, and there is no circular import.
- The Wordle routes import the same grid, keyboard, and server helper.
- The e2e suite passes 20 consecutive times in CI conditions without a retry.
- Existing unit, integration, and e2e tests pass after each step.

## Validation

Validated on 2026-12-24 for all requirements.

| Acceptance criterion                                                       | Result | Evidence                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:coverage` runs in CI and obeys the threshold                    | Met    | The command passes locally with 100% statements, branches, functions, and lines, and the thresholds are 100%. The `Tests` workflow runs the command. The run on GitHub passed in pull request #226.                                                                  |
| Each server module has one responsibility, and there is no circular import | Met    | See "Server Modules". `test/server-structure.spec.ts` finds circular imports in all TypeScript files of `src/`, also for types.                                                                                                                                      |
| The Wordle routes import the same grid, keyboard, and helper               | Met    | Both routes import `LetterGrid`, `LetterKeyboard`, and `LetterGame`. Both page servers use `createWordGameServer()` from `src/lib/server/word-game-server.ts`.                                                                                                       |
| The e2e suite passes 20 consecutive times in CI conditions                 | Met    | 20 of 20 consecutive runs of all 196 tests passed on commit `322d8f6`, with `CI=1`, an empty Vite cache, and no retry. Only this specification changed after that commit. These runs were local. On a GitHub runner, the suite passed one time in pull request #226. |
| Existing tests pass after each step                                        | Met    | The related tests passed after each step. At the end, `pnpm check`, `pnpm check:style`, and all 1180 unit, component, and integration tests, and all 196 e2e tests pass.                                                                                             |

### Server Modules

The former module `user.ts` has these parts now. An arrow means "imports". No import goes in the other direction.

| Module                 | Responsibility                                                                  | Imports                                                                        |
| ---------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `user.ts`              | Find or create a user, and store the last visit                                 | `session`, `uuid`                                                              |
| `analytics-fields.ts`  | The list of analytics fields, and all writes with the consent check             | None                                                                           |
| `preferences.ts`       | Check, store, and read the preferences, also those that an identity shares      | `analytics-fields`                                                             |
| `data-lifecycle.ts`    | Delete users, expired data, and empty identities                                | `analytics-fields`, `session`                                                  |
| `consent.ts`           | Store a consent decision, and delete the analytics data at a withdrawal         | `analytics-fields`, `data-lifecycle`, `session`                                |
| `similarity.ts`        | Calculate how similar two users are                                             | None                                                                           |
| `identity-matching.ts` | Put users of the same person in one identity                                    | `analytics`, `analytics-fields`, `data-lifecycle`, `preferences`, `similarity` |
| `device-signals.ts`    | Check and store the device data of the browser                                  | `analytics-fields`, `identity-matching`                                        |
| `visitor.ts`           | Create the user of a request when the app must store data                       | `session`, `user`                                                              |
| `word-game-server.ts`  | The common steps of the two Wordle games: load, guess, restart, and word length | `games/`, `request-body`, `visitor`, `word-games`                              |

The table does not show `db` and the input checks in `games/validate.ts`. The game storage is in `games/store.ts` and `games/results.ts`.

`updatePreferences()` is the only function for a preference update. `setDarkMode()`, `setLocale()`, and `setFunctionalPreferences()` are removed.

Each game keeps its rules in the folder of its route. The API routes of Queens and Spelwijze only parse the request, call `queens/play.server.ts` or `spelwijze/save.server.ts`, and return the response. The other routes contain no game rules, so they did not change for FR-008.

### Last Visit and Visit Counts

FR-011 changes the meaning of three stored values:

- **`lastSeen`**: The app writes it at most one time in each hour (`LAST_SEEN_INTERVAL_MS`). The loaded user row prevents most queries, and the condition in the SQL statement prevents a second write by simultaneous requests. Each request with a session can write it, also an API request. The stored time can thus be up to one hour older than the last request.
- **`visitCount`**: It counts the opened pages. Before this change, it counted all requests, for example each guess and each saved board. The existing counts stay, so they are too high in comparison with new counts.
- **`lastActiveAt`**: It is the time of the last opened page, and not of the last request. The identity matching and the list of nearby sessions use it.

A page navigation is a `GET` request for the document of a page, or for the data of a page from the client router. If the request for data comes from the same page (the `Referer` header), it is a reload of the data, for example after a guess. It does not count.

**Effect on the retention rule**: The daily task deletes a user without consent and game data 30 days after `lastSeen`. Because `lastSeen` can be one hour too old, the task can delete such a user up to one hour before the end of the 30 days. The rule in `004-privacy-data-lifecycle` and its code do not change. Expired analytics data has its own date, so FR-011 has no effect on it.

**Limits of the visit count**:

- In production, a static file server supplies the prerendered pages, such as the home page and `/about`. SvelteKit does not see these requests, and there is also no request for data if the router opens a page without server data, such as Queens. These visits do not count. Before this change, the API requests of these pages counted.
- If a visitor gives consent on a page, the app stores the device data immediately, but the network and browser data only at the next page navigation. `/about/you` thus shows them after the next reload.
- The router can request the data of a page when the mouse is above its link. This counts as a visit if the visitor does not click the link.

### Coverage

The thresholds in `vitest.config.ts` are 100% for statements, branches, functions, and lines. There are no ignore comments and no exclusions. Some guards and functions could not run, because the types and all callers exclude these cases. They are removed instead of tested: for example the check for missing regions in the Queens generator, and the last `throw` after the attempts of the Pinpoint generator. The measurement does not include the script parts of Svelte components. Component and e2e tests cover them, but their coverage is not measured.

### Shared Wordle Components

These components are in `src/lib/components/`. They contain the styles that were in the two routes.

| Component        | Contract                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- |
| `LetterGrid`     | The rows, the word length, and the bad guess state. Each row has a guess, an answer pattern, and a current flag. |
| `LetterKeyboard` | The guesses, the answer patterns, and the labels. It sends each key to the route.                                |
| `LetterGame`     | The form, the word length control, the loading state, the restart button, and the confetti.                      |

These differences are intentional and stay in the routes:

- Wordle has six guesses and joins i and j to ĳ. Impossible Wordle has no limit, shows the last six rows, and has a timer.
- Only Wordle sends single keys to the server when the browser has no JavaScript.
- Each route supplies its own state, statistics, and texts.

### Visual Comparison

A temporary browser script made 160 screenshots before and after the change: 40 states of `/wordle`, `/wordle-impossible`, `/spelwijze`, and the home page, in the light and dark themes, at 1280 px and 320 px. The states include typed letters, a bad guess, the loading state, the keyboard focus, a win, a loss, and the Dutch locale. The game data was test data, and reduced motion was active.

No page showed a visual difference. The theme button has small differences of its own between two runs of the same code. One screenshot showed a different scroll position of the background, and a second run did not show this. The HTML has three differences without an effect: `LetterGrid` has no `playing` class and no disabled inputs, and the restart button has no `selected` class and no `data-key`.

### Findings

1. The banner choice and the theme can be lost if the visitor clicks before the `/api/session` response arrives. The layout then applies the older server state. The e2e tests wait for the response, so they do not show this defect. This finding comes from a code review and was not reproduced.
2. The unstable e2e tests had two causes in this repository. First, the tests clicked before hydration, or created the response waiter too late. Second, the Queens puzzle generation blocked the browser: a 12-size board needed more than 60 seconds in one measurement. The search in `queens/game.ts` is corrected and finds the same solutions. In a sample of 300 boards of size 12, the longest time was 0.9 seconds.
3. A missing font on a development computer also makes "can navigate to the About page" fail, because the text has no height. This is not a defect of the app.
4. If a player paused Spelwijze, reloaded the page, and continued, the timer showed a negative time, for example "-1:-40". `loadGameFromServer()` in `GameState.svelte` did not restore the start time of a paused game. This is corrected, also for a game that an older version saved without a start time.
5. The key handler of the Wordle games put the key in a CSS selector. The key `"` thus made an invalid selector and an error in the console. This is corrected.
6. `/about` and the how-to-play pages of Wordle, Queens, and the Spelwijze solver had `csr = dev`. In production, the theme button, the menu, the language selector, and the consent banner did not work on these pages. This is corrected. The Content Security Policy did not change: each prerendered page contains the hash of its start script.
7. The Impossible Wordle page still has fixed texts in Dutch or English: the page title, the heading, the text at the end of a game, and the labels of the keys Enter and Backspace. The two Wordle pages read "empty" after a letter that the player typed but did not submit. These texts were not in the scope of this work. They are not corrected.

### Open Work

- [x] **FR-002**: Add the coverage provider, the `test:coverage` script, and the CI job summary and artifact.
- [x] **FR-003**: Add thresholds at the measured values. `README.md` explains how to increase them.
- [x] **FR-003**: Increase the thresholds until they are 100%. See "Coverage".
- [x] **FR-012**: Add the `data-app-ready` signal, create response waiters before the action, and add the e2e job.
- [x] **FR-002 and FR-012**: Make sure that the two jobs pass on GitHub.
- [x] **Finding 1**: Prevent that a late session response replaces a choice of the visitor. The stores keep the choice and store it again if the response has a different state. `test/client-state.spec.ts` and the e2e test "Late session response" check this. The e2e test failed with the old behavior.
- [x] **FR-001**: Add characterization tests for the components before the refactor. `test/components/wordle-pages.spec.ts` and `test/components/spelwijze-game.spec.ts` passed with the old and the new components. The bad guess test in `test-e2e/wordle.spec.ts` came after the refactor, and also passed with the old pages.
- [x] **FR-007**: Share the grid and the keyboard. See "Shared Wordle Components".
- [x] **FR-009**: Move `GameState.svelte`, `GameView.svelte`, and `WelcomeScreen.svelte` to `src/routes/spelwijze/`.
- [x] **FR-010**: Convert `GameState.svelte`, `WelcomeScreen.svelte`, and `spelwijze/+page.svelte` to runes. No Svelte file in `src/` uses `export let` or `$:` now.
- [x] **FR-001**: Add characterization tests for the identity matching and the shared preferences before the server refactor. The existing integration tests already covered all lines of the Wordle, Queens, and Spelwijze servers. The refactors for FR-004, FR-005, FR-006, and FR-008 did not change their expectations.
- [x] **FR-004**: Divide `user.ts`, and find circular imports with a test. See "Server Modules".
- [x] **FR-005**: Keep one function for a preference update.
- [x] **FR-006**: Move the common Wordle server steps into one helper.
- [x] **FR-008**: Move the Queens and Spelwijze rules out of the API routes.
- [x] **FR-011**: Limit the writes of `lastSeen`, and capture analytics only for page navigations. See "Last Visit and Visit Counts". The maintainer confirms the interval of one hour and the limits of the visit count in the pull request review.
- [x] **Finding 4**: Correct the Spelwijze timer after a pause and a reload. `test/components/spelwijze-timer.spec.ts` checks it.
- [x] **Finding 5**: Correct the key handler for the key `"`. `test/components/wordle-pages.spec.ts` checks it.
- [x] **Finding 6**: Load the client scripts on all prerendered pages. `test-e2e/production.spec.ts` uses the four controls on each prerendered page of the production build.
- [x] **FR-013**: Add component tests for the keyboard and focus behavior. They are in `test/components/` and run with `pnpm test`.
