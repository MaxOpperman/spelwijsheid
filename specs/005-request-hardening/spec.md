# Request Hardening

## Status

Draft. Priority: P1. Created: 2026-12-23.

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

## Open Questions

- [NEEDS CLARIFICATION: Does production run one app instance?] Compose defines one instance. For one instance, an in-memory limiter is sufficient. More instances need a shared store.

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
