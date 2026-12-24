# Server Structure and Tests

## Status

Partially complete. Priority: P2. Created: 2026-12-23. Updated: 2026-12-24. FR-002, FR-003, and FR-012 are implemented. See "Open Work" for the rest.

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

Validated on 2026-12-24 for FR-002, FR-003, and FR-012.

| Acceptance criterion                                         | Result      | Evidence                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:coverage` runs in CI and obeys the threshold      | Partial     | The command passes locally with 36.38% statements, 44.29% branches, 33.58% functions, and 36.34% lines. A test with a threshold above the measured value failed with exit code 1. The `Tests` workflow runs the command. The workflow run on GitHub is not verified, because the branch was not pushed. |
| Each server module has one responsibility                    | Not met     | FR-004 is open.                                                                                                                                                                                                                                                                                         |
| The Wordle routes import the same grid, keyboard, and helper | Not met     | FR-006 and FR-007 are open.                                                                                                                                                                                                                                                                             |
| The e2e suite passes 20 consecutive times in CI conditions   | Met locally | 20 of 20 consecutive runs passed with `CI=1`, an empty Vite cache, and no retry. The run on a GitHub runner is not verified.                                                                                                                                                                            |
| Existing tests pass after each step                          | Met         | `pnpm check`, `pnpm check:style`, all 209 unit and integration tests, and all 15 e2e tests pass after this step.                                                                                                                                                                                        |

### Findings

1. The banner choice and the theme can be lost if the visitor clicks before the `/api/session` response arrives. The layout then applies the older server state. The e2e tests wait for the response, so they do not show this defect. This finding comes from a code review and was not reproduced.
2. The unstable e2e tests had two causes in this repository. First, the tests clicked before hydration, or created the response waiter too late. Second, the Queens puzzle generation blocked the browser: a 12-size board needed more than 60 seconds in one measurement. The search in `queens/game.ts` is corrected and finds the same solutions. In a sample of 300 boards of size 12, the longest time was 0.9 seconds.
3. A missing font on a development computer also makes "can navigate to the About page" fail, because the text has no height. This is not a defect of the app.

### Open Work

- [x] **FR-002**: Add the coverage provider, the `test:coverage` script, and the CI job summary and artifact.
- [x] **FR-003**: Add thresholds at the measured values. `README.md` explains how to increase them.
- [ ] **FR-003**: Increase the thresholds in steps until they are 100%.
- [x] **FR-012**: Add the `data-app-ready` signal, create response waiters before the action, and add the e2e job.
- [ ] **FR-002 and FR-012**: Make sure that the two jobs pass on GitHub.
- [x] **Finding 1**: Prevent that a late session response replaces a choice of the visitor. The stores keep the choice and store it again if the response has a different state. `test/client-state.spec.ts` and the e2e test "Late session response" check this. The e2e test failed with the old behavior.
- [ ] **FR-001 and FR-004 to FR-011**: Do the refactors with characterization tests.
- [x] **FR-013**: Add component tests for the keyboard and focus behavior. They are in `test/components/` and run with `pnpm test`.
