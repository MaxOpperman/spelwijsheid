# Delivery and Supply Chain

## Status

Partially complete. Validated: 2026-12-24. The repository part of FR-001 to FR-004 is implemented. FR-005 to FR-010 and the maintainer actions are open. See "Validation". Priority: P1 for FR-001 to FR-004. P2 for the other requirements. Created: 2026-12-23.

## Context

GitHub Actions builds the image, and a self-hosted runner deploys it. The workflows already pin actions to commit hashes, and Dependabot has a cooldown period. Some other controls do not operate as intended.

### Evidence

This evidence shows the state on 2026-12-23, before the changes for FR-001 to FR-004.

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

- Decision (2026-12-24): FR-003 applies independently of the current repository setting. The available token cannot read the setting (HTTP 403), thus its value is unknown. `runner/README.md` gives the exact setting, and the maintainer confirms it in the pull request review.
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

## Validation

Validated on 2026-12-24. Docker, `sudo`, and `visudo` were not available. No image was built, and no deployment was done.

| Acceptance criterion                                         | Result  | Evidence                                                                                                                                                                                                                  |
| ------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A `.env` file is not present in the builder stage            | Partial | `test/docker-context.spec.ts` applies the `.dockerignore` patterns to `.env`, `.git`, `node_modules`, and all paths that the Dockerfiles copy. Not verified in a Docker build.                                            |
| The audit check fails for a known vulnerable bundled package | Not met | FR-005 is open.                                                                                                                                                                                                           |
| The application container does not run as root               | Not met | FR-006 is open.                                                                                                                                                                                                           |
| A changed word list fails the checksum test                  | Not met | FR-009 is open.                                                                                                                                                                                                           |
| A failed test on `main` prevents deployment                  | Not met | FR-010 is open.                                                                                                                                                                                                           |
| `README.md` contains tested rollback steps                   | Not met | FR-008 is open.                                                                                                                                                                                                           |
| FR-002: The packages have the necessary versions             | Met     | The lockfile has `@sveltejs/kit` 2.70.4 and `devalue` 5.9.4 (and 6.0.4 for `svelte`). `minimumReleaseAge` did not change. See "Audit result".                                                                             |
| FR-003: A fork cannot use the runner                         | Partial | `test/runner.spec.ts` shows that only the deploy workflow uses the runner, and that a fork event cannot start it. A fork can add its own workflow, thus the repository setting is also necessary. Not verified: HTTP 403. |
| FR-004: The runner has access only to the deployment task    | Partial | `test/runner.spec.ts` runs the deploy command with a replacement for the Docker CLI, and examines the `sudo` rule. Not verified on a runner. `runner/README.md` gives the remaining risk.                                 |

The type check, style check, unit suite, and production build pass. The e2e suite does not pass in this environment: one or two of 12 tests failed in each of five runs. The same runs with the earlier package versions also failed (four of four). The "About page" test in `home.spec.ts` failed in all nine runs. FR-012 in specification 008 contains the work on the e2e suite.

### Audit result

| Command             | Before                        | After                        |
| ------------------- | ----------------------------- | ---------------------------- |
| `pnpm audit`        | 16: 5 high, 6 moderate, 5 low | 7: 1 high, 2 moderate, 4 low |
| `pnpm audit --prod` | 0                             | 0                            |

The remaining high-severity result is `GHSA-3r8g-jcqq-3p5j` for `@sveltejs/kit`. It has a fix only in 3.1.1, and it applies to remote functions, which this app does not use. One moderate and two low results for Kit also have a fix only in version 3. The Kit 3 migration is a separate change. The other results are for `esbuild` (through `drizzle-kit`), `cookie` (through Kit), and `minimatch` (through `eslint`).

### Open Work

- [x] **FR-001**: Rename the Docker ignore file, exclude `.env` and `node_modules` in all folders, and add a test for the patterns.
- [ ] **FR-001**: Make sure that the Docker build check passes on the pull request.
- [x] **FR-002**: Update `@sveltejs/kit` to 2.70.4 and `devalue` to 5.9.4.
- [x] **FR-003**: Permit the deploy workflow only for this repository and `main`. Add a test that no other workflow uses the runner.
- [ ] **FR-003** (maintainer): Select **Settings → Actions → General → Approval for running fork pull request workflows from contributors → Require approval for all external contributors**.
- [x] **FR-004**: Remove privileged mode, full `sudo`, and the `docker` group from the runner files. Add one deploy command for root.
- [ ] **FR-004** (maintainer): Rebuild the runner immediately before the merge, and do the access check. See `runner/README.md`.
- [ ] **FR-004** (maintainer): Accept the remaining risk of the Docker socket, or move the runner to a separate host.
- [ ] (maintainer): Answer the open question about a shared builder cache.
- [ ] **FR-005** to **FR-010**: Not started. A change to `docker-compose.yml` or `runner/deploy.sh` for these requirements makes a new runner rebuild necessary.
