# Privacy and Data Lifecycle

## Status

Draft. Priority: P1. Created: 2026-12-23.

## Context

The README promises consent-first analytics. It also states that withdrawal of consent immediately unlinks the instance. The implementation does not fully obey these statements, and it does not delete analytics data.

### Evidence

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

## Open Questions

- [NEEDS CLARIFICATION: Are streaks functional data or analytics data?] Recommendation: treat them as functional data, because they are a game feature. Correct the schema comment and the consent text.
- [NEEDS CLARIFICATION: Are exact coordinates and postal code necessary?] Recommendation: store only country and region. Remove the map.
- [NEEDS CLARIFICATION: Which inactivity period applies to FR-009?] Recommendation: 30 days without game data.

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
