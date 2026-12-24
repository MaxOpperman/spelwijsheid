# Request Hardening

## Status

Partially complete. Priority: P1. Created: 2026-12-23. Implemented: 2026-12-24. One acceptance criterion is not verified, because it needs Docker. See "Validation".

## Context

The API routes accept request bodies without schema validation. The app has no rate limits and sends no security headers. Each request without a known cookie creates a database row.

### Evidence

These results come from a local production build on 2026-12-23.

- `POST /api/preferences` with the body `null` returns HTTP 500. The consent and queens routes read the body in the same way.
- `POST /api/preferences` accepts `timezone: "Not/AZone"` with HTTP 200. After that, `/about/you` returns HTTP 500 for this visitor, because the date format functions reject the value.
- `POST /api/games/queens` with a very large time returns HTTP 500 because of an integer overflow. A time of `0` is accepted as a win.
- `POST /api/games/spelwijze?locale=<any text>` creates a new row for each value. Each row can contain any JSON up to the adapter limit (512 KB by default). One client can fill the database.
- A request for an unknown path returns 404, but it also creates a user and sets a cookie. Bots thus increase the `users` table.
- Responses have no `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, or frame protection.
- `src/app.html` loads two external stylesheets without Subresource Integrity.
- Each visitor can start a Pinpoint generation. One generation can make three AI calls, and each call can take 240 seconds. The app has no global concurrency limit. New cookies avoid the limit for each visitor.
- `generationState` and `generationTokens` in the Pinpoint modules keep entries for visitors who do not return.
- `docker-compose.yml` does not set `ORIGIN`. In a local test without `ORIGIN`, form actions over HTTP returned 403. The local Docker setup in the README thus cannot submit Wordle or Pinpoint forms.

## User Scenarios

### Scenario 1: Send invalid data

As a client, I get a clear 4xx response for invalid data. The server stores nothing.

### Scenario 2: Play during abuse

As a player, I can continue to play while a different client sends many requests.

### Scenario 3: Run the app locally

As a developer, I can follow the README and submit all game forms over local HTTP.

## Requirements

- **FR-001**: Each API route and form action must validate its input at the boundary. Invalid input must return 400 and must not change data.
- **FR-002**: Validation must check type, length, range, and permitted values. Locales must come from `LOCALES`. The runtime must recognize each time zone.
- **FR-003**: Game state must have a size limit for each game. The limit must be much smaller than the adapter limit.
- **FR-004**: The number of stored states for each user must have a fixed maximum.
- **FR-005**: The app must create a user only when it must store data for that visitor. A 404, a static asset, or a prerendered page must not create a user.
- **FR-006**: The app must limit writes for each session and for each trusted client IP address. It must return 429 with `Retry-After`.
- **FR-007**: The write limit must permit normal play. Note that Spelwijze saves the game approximately one time each second.
- **FR-008**: Pinpoint must have a global concurrency limit and a maximum queue length. When the queue is full, the visitor must see a translated message.
- **FR-009**: Pinpoint must remove expired generation data. It must limit the length of a guess before it calculates the edit distance.
- **FR-010**: All responses must have the security headers from "Evidence". Prerendered pages must also have a policy.
- **FR-011**: The Content Security Policy must use SvelteKit nonces or hashes. It must not permit `unsafe-inline` scripts. The theme script in `app.html` must continue to operate before the first paint.
- **FR-012**: Production must set `ORIGIN` and an explicit `BODY_SIZE_LIMIT`. Document both variables.
- **FR-013**: Log messages must not contain request bodies, session values, or IP addresses.
- **FR-014**: The app must get the client IP address through a configured trusted proxy. Without that configuration, it must use the socket address and ignore forwarded headers.

## Dependencies

- FR-010 is easier after `004-privacy-data-lifecycle` removes the external stylesheets.

## Decisions

- **Does production run one app instance?** Decision (2026-12-24): The recommendation is adopted. The limiter and the Pinpoint queue are in memory, because Compose defines one instance. More instances need a shared store. The maintainer confirms this in the pull request review.
- **Write limits**: A session can send 100 writes at the same time, and 5 each second. An address can send 1000, and 50 each second. An address without a user can send 200, and 1 each second. The address limits are high, because a school or a proxy can put many players behind one address.
- **Client address**: The server ignores forwarded headers without `ADDRESS_HEADER`. If it then gets a forwarded header, it writes a warning and stores no IP address for analytics. The address of a proxy would connect visitors who do not know each other.
- **Styles**: The policy permits inline `style` attributes, because the components use them for calculated values, and an attribute cannot start a script. Style elements need a nonce or a hash. The confetti library adds one style element, and the policy contains its hash.
- **Headers**: `adapter-node` sends static and prerendered files before the request hook. Thus `scripts/server.js` adds the headers to all responses. A prerendered page has its script policy in a `<meta>` element.
- **User creation**: Only a valid write adds a user. A new Queens board without marks and a Spelwijze game without words are not stored for a visitor without a user. A reload then shows a different puzzle.

### Known Limits

- Two first writes at the same time from one new visitor without a cookie can add two users. The browser keeps the last cookie, and the retention task deletes a user without data.
- The server does not delete old `game_states` rows with unknown locales. The app does not read them.

## Non-Goals

- Do not extend the scanner path list. It decreases noise, but it is not a security boundary.
- Do not add a CAPTCHA.

## Acceptance Criteria

- Tests for each route cover `null`, a wrong type, an oversized value, an unknown locale, and an out-of-range number. No test returns 500.
- A test sends 100 requests for unknown paths. The number of users does not change.
- A test exceeds the write limit and gets 429. A second visitor can continue.
- A test starts more Pinpoint generations than the limit. The number of simultaneous AI calls does not exceed the limit.
- An e2e test finds no CSP violation on each route in light and dark mode.
- The local Docker setup from the README can submit a Wordle guess.

## Validation

Validated on 2026-12-24 with the unit suite and the full e2e suite. The `production` project of the e2e suite uses a production build, `scripts/server.js`, and the values from `docker-compose.yml`.

| Acceptance criterion                                        | Result       | Evidence                                                                                                                                                                                |
| ----------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invalid input to each route does not return 500             | Met          | `test/api.integration.spec.ts`, `test/games-api.integration.spec.ts`, and `test/wordle-actions.integration.spec.ts` send invalid values and get 400.                                    |
| 100 unknown paths add no user                               | Met          | `test/hooks.integration.spec.ts` counts the users. `test-e2e/production.spec.ts` opens all pages and gets no `uid` cookie.                                                              |
| The write limit returns 429, and a second visitor continues | Met          | `test/hooks.integration.spec.ts` tests the session and address limits. The e2e test shows the message, and then plays again.                                                            |
| Simultaneous AI calls stay below the limit                  | Met          | `test/pinpoint.integration.spec.ts` starts more generations than the limit with a simulated AI service.                                                                                 |
| No CSP violation on each route in light and dark mode       | Met          | `test-e2e/csp.spec.ts` opens the 16 routes in both themes, with the development server and the production build.                                                                        |
| The local Docker setup can submit a Wordle guess            | Not verified | Docker was not available. The production server accepted a guess over local HTTP with the same values. The `Docker image building check` workflow now submits a guess to the container. |

### Open Work

- [x] **FR-001 and FR-002**: Validate the input of each API route and form action.
- [x] **FR-003 and FR-004**: Limit the size of each state, and permit only known keys. A user has a maximum of 21 states.
- [x] **FR-005**: Add a user only at the first valid write.
- [x] **FR-006 and FR-007**: Limit the writes for each session and address.
- [x] **FR-008 and FR-009**: Limit the Pinpoint generations, the queue, and the length of a guess. Remove expired data.
- [x] **FR-010 and FR-011**: Add the security headers and the Content Security Policy.
- [x] **FR-012**: Set `ORIGIN` and `BODY_SIZE_LIMIT`. The deploy command stops without a valid `ORIGIN`.
- [x] **FR-013**: Remove request data and error text from external sources from the logs.
- [x] **FR-014**: Use `ADDRESS_HEADER` and `XFF_DEPTH` for a trusted proxy.
- [ ] Make sure that the Docker workflow submits the Wordle guess in the pull request.

### Actions for the Maintainer

- Set the secret `ORIGIN` to the public address before the merge. Without it, the deployment stops, and the earlier version continues.
- If the application is behind a reverse proxy, set `ADDRESS_HEADER` and `XFF_DEPTH`. See "Reverse proxy" in the root `README.md`.
- Rebuild the runner, because `docker-compose.yml`, `runner/deploy.sh`, and `runner/sudoers` changed. See `runner/README.md`.
