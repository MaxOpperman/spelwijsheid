# Delivery and Supply Chain

## Status

Draft. Priority: P1 for FR-001 to FR-004. P2 for the other requirements. Created: 2026-12-23.

## Context

GitHub Actions builds the image, and a self-hosted runner deploys it. The workflows already pin actions to commit hashes, and Dependabot has a cooldown period. Some other controls do not operate as intended.

### Evidence

- **The Docker ignore file has a wrong name.** The file is `..dockerignore`. Docker reads `.dockerignore`. Thus `COPY . .` copies `.git`, a local `.env`, and `node_modules` into the build stage. The final image copies only `build`, but the builder layers and caches can contain secrets.
- **The production audit gives a false result.** `pnpm audit --prod` reports no vulnerabilities. `pnpm audit` reports 16: 5 high, 6 moderate, and 5 low. `@sveltejs/kit` and `devalue` are `devDependencies`, but the build bundles them into the server.
- **Fixes are available.** The high-severity advisories are for `devalue` before 5.9.3 and `@sveltejs/kit` through 3.1.0. The Kit advisory applies to remote functions, which this app does not use. Two moderate Kit advisories have a fix in 2.70.4. PR #208 updates Kit to version 3, but its test and Docker checks fail.
- **The container runs as root.** The Dockerfile has no `USER` instruction.
- **The runner has full host access.** The repository is public. `runner/docker-compose.yml` uses `privileged: true` and mounts the Docker socket. The runner user has `sudo` without a password. A workflow from a fork that runs on this runner can control the host.
- **Default database credentials apply silently.** Compose uses a published password if the secrets are absent.
- **Deployment uses the `latest` tag.** The workflow also publishes a commit tag, but it does not deploy that tag. A rollback is thus not direct.
- **Word lists have no fixed version.** `scripts/download-wordlist.js` downloads from `master` and `main` without a checksum. It also runs as a `preinstall` script. A build can change the games without a code change.
- **CI does not run the e2e suite.** The deploy workflow does not wait for the test workflow.

## User Scenarios

### Scenario 1: Trust a build

As a maintainer, I can build the same commit two times and get the same application content.

### Scenario 2: Find a runtime vulnerability

As a maintainer, I get a failed check when a bundled package has a high-severity vulnerability.

### Scenario 3: Go back to an earlier release

As a maintainer, I can deploy an earlier commit without a rebuild.

## Requirements

- **FR-001**: Rename `..dockerignore` to `.dockerignore`. Make sure that the build context has no `.git`, `.env`, or `node_modules`.
- **FR-002**: Update `devalue` to 5.9.3 or later and `@sveltejs/kit` to 2.70.4 or later. Do the Kit 3 migration as a separate change.
- **FR-003**: A workflow from a fork must not run on the self-hosted runner. Repository settings must require approval for all external contributors.
- **FR-004**: The runner must not have `privileged: true`. Its access must be limited to the deployment task.
- **FR-005**: CI must audit all packages that the build bundles. A high-severity result must fail the check, unless a documented exception with an expiry date applies.
- **FR-006**: The application container must run as a user without root privileges. The `geoip-data` volume must stay writable.
- **FR-007**: Production must not start with the default database password. Local development can use it.
- **FR-008**: Deployment must use the commit tag or image digest. It must do a health check and keep the previous image for a rollback.
- **FR-009**: Word lists must use a fixed upstream commit and a SHA-256 checksum.
- **FR-010**: Deployment must start only after the unit, type, style, and e2e checks pass for the same commit.

## Open Questions

- [NEEDS CLARIFICATION: Do the repository settings block fork workflows on the runner?] The token for this review could not read these settings.
- [NEEDS CLARIFICATION: Did a person build an image locally with a real `.env` and share the builder cache?] If so, replace the secrets in that file.

## Non-Goals

- Do not change the hosting provider.
- Do not add image signing in this specification.

## Acceptance Criteria

- A test file with the name `.env` is not present in the builder stage.
- The audit check fails on a test branch that has a known vulnerable bundled package.
- `docker compose exec spelwijsheid id -u` does not return `0`, and the GeoIP download succeeds.
- A build with a changed word list fails the checksum test.
- A failed test on `main` prevents deployment.
- `README.md` contains tested rollback steps.
