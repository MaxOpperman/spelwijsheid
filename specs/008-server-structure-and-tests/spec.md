# Server Structure and Tests

## Status

Draft. Priority: P2. Created: 2026-12-23.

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

- [NEEDS CLARIFICATION: Does the 100% rule include Svelte markup and configuration files?] Recommendation: apply it to TypeScript logic, and use component and e2e tests for markup.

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
