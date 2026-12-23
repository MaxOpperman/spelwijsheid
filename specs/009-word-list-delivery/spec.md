# Word List Delivery

## Status

Draft. Priority: P2. Created: 2026-12-23.

## Context

The Spelwijze game and both solvers put full word lists in the page data. The server also filters the lists again for each request.

### Evidence

These sizes are uncompressed HTML responses from a local production build on 2026-12-23.

| Route               | English (US) | Dutch    |
| ------------------- | ------------ | -------- |
| `/spelwijze-solver` | 1.03 MB      | 11.83 MB |
| `/wordle-solver`    | 0.39 MB      | 1.09 MB  |

- `/spelwijze-solver` sends two almost equal lists: one with accents and one without accents.
- `getSolverWords()` and `getSolverLists()` filter the full list for each request. Only the raw file has a cache.
- `/wordle-solver` creates eight lists for each request.
- Each Wordle request creates a new `Set` of all permitted words. Impossible Wordle also creates a new `Set` for each guess.
- The browser cannot cache a word list separately, because the list is part of the page.

## User Scenarios

### Scenario 1: Open a solver on a mobile network

As a visitor, I see the solver controls quickly. A loading state shows that the word list is not ready.

### Scenario 2: Return to a solver

As a returning visitor, I do not download an unchanged word list again.

### Scenario 3: Change the language

As a visitor, I get the correct list after a language change.

## Requirements

- **FR-001**: The HTML of each game and solver route must not contain a full word list.
- **FR-002**: The app must supply each derived list from a versioned URL with an immutable cache policy.
- **FR-003**: The server must calculate each derived list a maximum of one time for each process, or during the build.
- **FR-004**: Text responses must use compression. Document if the app or the proxy supplies it.
- **FR-005**: The Spelwijze solver must use one list with accents. It must derive the normalized form in the browser, or use a compact map.
- **FR-006**: The server must keep one permitted-word `Set` for each locale and length.
- **FR-007**: The page must show the shared `LoadingState` during the download. It must show a translated error with a retry action if the download fails.
- **FR-008**: Solver results must not change for the same input.
- **FR-009**: Wordle must continue to keep the answer on the server until the game ends.

## Performance Targets

- The HTML of each route is less than 100 KB before compression.
- The compressed Dutch solver list is less than 1.5 MB. Measure this value before implementation and correct the target if necessary.
- A second visit downloads zero bytes of an unchanged list.

## Dependencies

- `006-delivery-supply-chain` FR-009 supplies the fixed list version for the URL.

## Non-Goals

- Do not change the dictionaries or the filter rules.
- Do not move the solver calculations to the server.

## Acceptance Criteria

- An automated test checks the HTML size limit for each route and locale.
- A test compares old and new solver results for a fixed set of Dutch and English inputs. The set includes `ij`, accents, and capital letters.
- A test shows that two requests for the same list calculate it one time.
- An e2e test covers the loading, error, retry, and language-change states.
