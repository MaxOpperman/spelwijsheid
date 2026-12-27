# Word List Delivery

## Status

Complete. Priority: P2. Created: 2026-12-23. Updated: 2026-12-24. FR-001 to FR-009 are implemented.

## Context

The Spelwijze game and both solvers put full word lists in the page data. The server also filters the lists again for each request.

### Evidence

This section describes the code before the implementation. These sizes are uncompressed HTML responses from a local production build on 2026-12-23.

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
- The compressed Dutch solver list is less than 1.5 MB. The measured value is 1.36 MB, so the target did not change. See "Measurements".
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

## Design

- The URL of a list is `/api/word-lists/<name>/<locale>/<version>`. The version contains `WORD_LIST_VERSIONS` and a hash of the calculated list, because the cache policy is immutable. An unknown name, locale, or version gives status 404 with `no-store`.
- `solver` contains the words with accents. The Spelwijze game and solver use the same URL, and the browser calculates the form without accents.
- `wordle-solver` contains each word one time, with the `ĳ` character. The browser calculates the eight earlier lists from it.
- The server keeps only the compressed copy of each published list. It decompresses the list for a client that does not accept gzip.
- **Compression**: The app supplies it, because the repository exposes the Node port directly and contains no proxy configuration. `adapter-node` compresses the static and prerendered files during the build. The app compresses word lists one time, and compresses other text responses in `src/hooks.server.ts`. There is no new dependency.
- A word list request does not use a session, the database, or analytics.
- If a deployment changes the version while a page is open, the list request gives status 404. The retry action then reloads the page.
- Decision (2026-12-24): Use only gzip. The maintainer confirms it in PR review.

## Measurements

These values are from Node 22 on 2026-12-24, before the implementation. "Brotli 9" and "Brotli 11" are quality levels.

| List            | Locale | Words   | Text    | gzip    | Brotli 9 | Brotli 11 |
| --------------- | ------ | ------- | ------- | ------- | -------- | --------- |
| `solver`        | nl-NL  | 411,256 | 5.09 MB | 1.36 MB | 1.31 MB  | 1.16 MB   |
| `solver`        | en-US  | 46,232  | 0.42 MB | 0.15 MB | 0.14 MB  | 0.13 MB   |
| `solver`        | en-GB  | 46,257  | 0.42 MB | 0.15 MB | 0.14 MB  | 0.13 MB   |
| `wordle-solver` | nl-NL  | 57,480  | 0.41 MB | 0.15 MB | 0.14 MB  | 0.10 MB   |
| `wordle-solver` | en-US  | 21,265  | 0.15 MB | 0.06 MB | 0.06 MB  | 0.05 MB   |
| `wordle-solver` | en-GB  | 21,187  | 0.15 MB | 0.06 MB | 0.06 MB  | 0.05 MB   |

For the Dutch `solver` list, gzip used 0.2 seconds, Brotli 9 used 0.7 seconds, and Brotli 11 used 9 seconds. Brotli 9 decreases the size by only 4%. Brotli 11 is too slow for the first visitor after a start.

The HTML of the production build after the implementation is the same size for all three locales:

| Route                | HTML    | HTML with gzip |
| -------------------- | ------- | -------------- |
| `/spelwijze`         | 6.1 KB  | 2.0 KB         |
| `/spelwijze-solver`  | 7.9 KB  | 2.4 KB         |
| `/wordle-solver`     | 10.0 KB | 2.7 KB         |
| `/wordle`            | 16.6 KB | 2.8 KB         |
| `/wordle-impossible` | 14.5 KB | 2.8 KB         |
| `/queens`            | 2.7 KB  | 0.9 KB         |
| `/pinpoint`          | 6.2 KB  | 2.1 KB         |

## Validation

Validated on 2026-12-24.

| Acceptance criterion                                       | Result | Evidence                                                                                                                                                                                       |
| ---------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A test checks the HTML size for each route and locale      | Met    | `test-e2e/word-lists.spec.ts` checks seven routes in three locales on the development server. "Measurements" gives the values of a local production build.                                     |
| A test compares old and new solver results                 | Met    | `test/fixtures/solver-golden.json` contains 108 results from the earlier code. `test/word-lists.spec.ts` gets the same results through the new URL. It also compares all the calculated lists. |
| Two requests calculate a list one time                     | Met    | `test/word-lists.spec.ts` counts the calculations of all six lists.                                                                                                                            |
| E2e tests cover loading, error, retry, and language change | Met    | `test-e2e/word-lists.spec.ts` covers these states on the three routes, and also a late response for the old language.                                                                          |
| A second visit downloads zero bytes                        | Met    | `test-e2e/word-lists.spec.ts` reads a transfer size of zero after a second visit and a reload.                                                                                                 |
| FR-004: Text responses use compression                     | Met    | `test/compression.spec.ts` and `test/word-lists.spec.ts`. The local production build gave gzip HTML and lists.                                                                                 |
| FR-006: One permitted-word set for each locale and length  | Met    | `test/word-lists.spec.ts` gets the same `Set` for each repeated request.                                                                                                                       |
| FR-009: The Wordle answer stays on the server              | Met    | `test/wordle-actions.integration.spec.ts` finds no answer in the page data before the end.                                                                                                     |

The type check, style check, unit suite, coverage thresholds, and full e2e suite (110 tests) pass. The Docker image and the production deployment are not verified, because this computer has no Docker.

### Open Work

- [x] **FR-001**: Remove the word lists from the HTML.
- [x] **FR-002**: Supply each list from a versioned URL with an immutable cache policy.
- [x] **FR-003**: Calculate each list a maximum of one time for each process.
- [x] **FR-004**: Compress the word lists, HTML, and JSON in the app.
- [x] **FR-005**: Use one list with accents for the Spelwijze solver.
- [x] **FR-006**: Keep one permitted-word `Set` for each locale and length.
- [x] **FR-007**: Show `LoadingState`, and a translated error with a retry action.
- [x] **FR-008**: Keep the solver results.
- [x] **FR-009**: Keep the Wordle answer on the server until the game ends.
