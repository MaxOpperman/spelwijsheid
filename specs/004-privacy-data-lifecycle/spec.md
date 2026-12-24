# Privacy and Data Lifecycle

## Status

Complete. Priority: P1. Created: 2026-12-23. Validated: 2026-12-24. FR-001 to FR-013 are implemented. See "Validation". The maintainer confirms the decisions in the pull request review.

## Context

The README promises consent-first analytics. It also states that withdrawal of consent immediately unlinks the instance. The implementation does not fully obey these statements, and it does not delete analytics data.

### Evidence

This evidence describes the code before the implementation.

- **Withdrawal keeps the data.** A local test gave consent and then withdrew it. The row still contained the IP address, browser, operating system, screen size, CPU cores, and visit count. `setConsentAndUnlinkInstance()` clears only `identityId`, `fingerprintHash`, and `matchConfidence`.
- **Withdrawal has a race condition.** In the same test, `fingerprintHash` had a value again after withdrawal. `hooks.server.ts` starts `captureAnalytics()` before the consent route runs. The capture then finishes after the route. `coupleInstance()` also writes the fingerprint before it checks consent.
- **Retention is not enforced.** `dataRetentionExpiresAt` is written and shown, but no code reads it to delete data. No code sets `deletedAt`.
- **Withdrawal removes the expiry date.** `setConsent()` sets `dataRetentionExpiresAt` to `null` while the analytics data stays in the row.
- **Some data ignores consent.** The schema marks streak fields as "only stored with analytics consent". `updateStreak()` writes them for all visitors.
- **Third parties receive the IP address before consent.** `src/app.html` loads styles from cdnjs and jsDelivr. The map on `/about/you` loads tiles from OpenStreetMap.
- **The salt can be empty.** `docker-compose.yml` sets `FINGERPRINT_SALT` to an empty string if the secret is absent. The `??` operator in `analytics.ts` accepts the empty string. The hash then has no salt, and the app gives no warning.
- **Location is not coarse.** The app stores latitude, longitude, postal code, and accuracy radius. The README says "coarse geolocation".

## User Scenarios

### Scenario 1: Withdraw consent

As a visitor, I can withdraw analytics consent. The app then deletes my analytics data and stores no new analytics data.

### Scenario 2: Delete my data

As a visitor, I can delete all data that the app stores about me from `/about/you`.

### Scenario 3: Let data expire

As a visitor, I know that the app deletes my analytics data on the date that it shows to me.

## Requirements

- **FR-001**: Withdrawal must set all analytics fields to `null` or to their default value in the same transaction as the consent change.
- **FR-002**: The schema or one server module must contain a single list of analytics fields. Capture, withdrawal, and expiry must use this list.
- **FR-003**: Each analytics write must check consent in the same database statement. A write that started before withdrawal must not change the row after withdrawal.
- **FR-004**: The app must not write a fingerprint without consent.
- **FR-005**: A scheduled task must delete expired analytics data at least one time each day. It must be safe to run more than one time.
- **FR-006**: The app must delete an identity that has no members.
- **FR-007**: The visitor must be able to change consent after the first decision.
- **FR-008**: The visitor must be able to delete the user row, game states, game results, and session. The interface must ask for confirmation.
- **FR-009**: The app must delete inactive users that have no consent and no game data after a documented period.
- **FR-010**: The app must host its icon fonts and flag styles. It must not contact a third party before the visitor accepts that contact.
- **FR-011**: The map must load external tiles only after an explicit action by the visitor.
- **FR-012**: In production, the app must not calculate fingerprints if the salt is empty or has the default value. It must log one warning without secret data.
- **FR-013**: The consent text, README, schema comments, and stored fields must agree. Increase `CONSENT_VERSION` if the data categories change.

## Decisions

The maintainer confirms these decisions in the pull request review.

- **Decision (2026-12-24)**: Streaks are functional data, because they are a game feature. The recommendation was adopted. The schema comment and the consent text are correct now.
- **Decision (2026-12-24)**: The app stores only the country and the region. The recommendation was adopted. The migration deletes the city, postal code, latitude, longitude, and accuracy radius. It also deletes the subregion and the GeoIP time zone, because these can be more precise than the region. The continent, EU membership, region code, and registered country stay, because they are not more precise than the country and the region.
- **Decision (2026-12-24)**: The map and the Leaflet packages are removed. This satisfies FR-011, because the app loads no map tiles.
- **Decision (2026-12-24)**: The inactivity period is 30 days without a visit, for a user without analytics consent and without game data. The recommendation was adopted. If this visitor returns, the preferences have their default values.
- **Decision (2026-12-24)**: `CONSENT_VERSION` is now `2026-12-24`. The new version stores less data and adds no data category. Thus, consent for version `2026-07-01` stays valid, and the app does not ask these visitors again. The row keeps the version that the visitor accepted.
- **Decision (2026-12-24)**: The consent ends when the analytics data expires, and the banner asks the visitor again. If the consent stayed, the next request would collect the same data again.
- **Decision (2026-12-24)**: The unused column `deleted_at` is removed, because the app deletes the full row.
- **Decision (2026-12-24)**: The interface asks for confirmation before it deletes all data. It does not ask for confirmation of a withdrawal, because withdrawal must be as easy as consent.
- **Decision (2026-12-24)**: The migration also deletes the analytics data of users without consent, the empty identities, and all fingerprint hashes. The database does not show if a hash has a secret salt. The app calculates the hash again at the next visit.

## Implementation

- **Field list**: `src/lib/server/analytics-fields.ts` contains `ANALYTICS_FIELDS`, the reset values, and the consent condition for each write.
- **Withdrawal, deletion, and retention**: `src/lib/server/data-lifecycle.ts`.
- **Schedule**: `src/lib/server/retention-schedule.ts` runs the retention task in the Node process of the app, at the start and then every 12 hours. `init` in `src/hooks.server.ts` starts it. It does not start during the build, the tests, or `pnpm dev`. Refer to "Retention task" in `README.md`.
- **Icons**: `src/lib/styles/icons.css` contains only the icons and flags that the app uses. The files come from the same package versions that the CDN supplied.

## Non-Goals

- Do not add new analytics.
- Do not give legal advice. This specification does not prove compliance with the GDPR.

## Acceptance Criteria

- A test gives consent, stores each analytics field, and withdraws consent. All fields in the FR-002 list are then empty.
- A test delays a capture until after withdrawal. The row stays empty.
- A test moves the expiry date to the past and runs the task. The task removes only the expired analytics data.
- A test deletes a visitor. No row in any table refers to that visitor.
- An e2e test opens each public route without consent. The browser sends no request to a third party.
- A schema test fails if a new analytics column is not in the FR-002 list.

## Validation

Validated on 2026-12-24.

| Acceptance criterion                                       | Result | Evidence                                                                                                                                                                                                                     |
| ---------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Withdrawal empties all fields in the FR-002 list           | Met    | `test/data-lifecycle.integration.spec.ts` sets each field, withdraws consent through the route, and compares each field with its reset value.                                                                                |
| A delayed capture does not change the row after withdrawal | Met    | The test holds a capture in the geolocation step until after the withdrawal. More tests withdraw consent before the fingerprint write and before the identity link. The tests failed when the consent condition was removed. |
| The task removes only expired analytics data               | Met    | The test runs the task two times with one expired visitor and one current visitor. The second run changes nothing.                                                                                                           |
| No row refers to a deleted visitor                         | Met    | The test reads all tables after `DELETE /api/user`. The e2e test makes sure that the interface asks for confirmation and that the session is new.                                                                            |
| No third-party request without consent                     | Met    | `test-e2e/third-party.spec.ts` opens each page in `src/routes`. All route tests failed with the old `app.html`.                                                                                                              |
| The schema test finds a new analytics column               | Met    | The test fails if a column of `users` is not in the FR-002 list or in the list of functional fields.                                                                                                                         |

More checks:

- The production build ran without a database and did not start the task. The production server then started and ran the task one time against a PGlite database.
- With an empty salt, the production server stored no fingerprint and logged one warning.
- A temporary browser script compared the GitHub icon, the arrow icon, and the flag with the old CDN styles. The images were identical.
- The migration test applies the new migrations to a database with data from the older schema. A run on a copy of the production database is not verified, because it is not available here. The Docker image build is not verified, because Docker is not available here.

### Open Work

- [x] **FR-001 to FR-004**: Delete the analytics data at withdrawal, use one field list, and check the consent in each write.
- [x] **FR-005, FR-006, and FR-009**: Add the retention task.
- [x] **FR-007 and FR-008**: Add the privacy controls to `/about/you` in all locales.
- [x] **FR-010**: Host the icon fonts and flags.
- [x] **FR-011**: Remove the map.
- [x] **FR-012**: Refuse an empty or public salt in production.
- [x] **FR-013**: Align the consent text, README, schema comments, and stored fields.

### Actions for the Maintainer

- Make sure that the secret `FINGERPRINT_SALT` has a random value. If not, the app calculates no fingerprints.
- PostgreSQL hides a dropped column, but the old values can stay in the data files until the rows are written again. Run `VACUUM FULL users;` one time after the deployment to remove them. Old backups also contain the exact location.
