# Delivery and Supply Chain

## Status

Partially complete. Validated: 2026-12-24. FR-001 to FR-010 are implemented in the repository. The Docker build check passes on GitHub. A real deployment and the maintainer actions are open. See "Validation". Priority: P1 for FR-001 to FR-004. P2 for the other requirements. Created: 2026-12-23.

## Context

GitHub Actions builds the image, and a self-hosted runner deploys it. The workflows already pin actions to commit hashes, and Dependabot has a cooldown period. Some other controls do not operate as intended.

### Evidence

This evidence shows the state on 2026-12-23, before the changes for this specification.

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

- Decision (2026-12-24): The deploy command enforces FR-007. The Compose file keeps the default password, because local development uses the same file. The maintainer confirms this in the pull request review.
- Decision (2026-12-24): A failed health check stops the deployment and does not start the previous image automatically, because a rollback does not undo a database migration. The maintainer confirms this in the pull request review.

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

Validated on 2026-12-24. Docker, `sudo`, and `visudo` were not available locally. The `Docker image building check` on GitHub built the image and started the stack. No deployment was done.

| Acceptance criterion                                         | Result  | Evidence                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A `.env` file is not present in the builder stage            | Met     | `test/docker-context.spec.ts` applies the `.dockerignore` patterns to `.env`, `.git`, `node_modules`, and all paths that the Dockerfiles copy. The Docker build check makes a `.env` file and looks for it in the builder stage. The check passed in pull request #219.                                           |
| The audit check fails for a known vulnerable bundled package | Met     | With the lockfile from before FR-002, `scripts/audit.js` fails for four high-severity `devalue` advisories. With the current lockfile it passes with one exception. `test/audit.spec.ts` includes an expired exception and an audit without a report.                                                             |
| The application container does not run as root               | Partial | `test/container.spec.ts` examines the `USER` instruction and the `geoip-permissions` service. The Docker build check starts the stack with a volume that root owns, reads the user ID, and writes to the volume. This check passed in pull request #219. Not verified: no GeoIP download was done in a container. |
| A changed word list fails the checksum test                  | Met     | `test/download-wordlist.spec.ts` runs the installation script with changed content: it exits with code 1 and writes no files. The script runs in each image build.                                                                                                                                                |
| A failed test on `main` prevents deployment                  | Partial | `test/runner.spec.ts` shows that the build needs all checks, and that the deployment needs the build. Not verified in GitHub Actions.                                                                                                                                                                             |
| `README.md` contains tested rollback steps                   | Partial | `README.md` contains the steps. `test/runner.spec.ts` runs the deploy command with a replacement for the Docker CLI, and examines the images that it keeps. Not tested with Docker.                                                                                                                               |
| FR-002: The packages have the necessary versions             | Met     | The lockfile has `@sveltejs/kit` 2.70.4 and `devalue` 5.9.4 (and 6.0.4 for `svelte`). `minimumReleaseAge` did not change. See "Audit result".                                                                                                                                                                     |
| FR-003: A fork cannot use the runner                         | Partial | `test/runner.spec.ts` shows that only the deploy workflow uses the runner, and that a fork event cannot start it. A fork can add its own workflow, thus the repository setting is also necessary. Not verified: HTTP 403.                                                                                         |
| FR-004: The runner has access only to the deployment task    | Partial | `test/runner.spec.ts` runs the deploy command with a replacement for the Docker CLI, and examines the `sudo` rule. Not verified on a runner. `runner/README.md` gives the remaining risk.                                                                                                                         |
| FR-007: Production does not start with the default password  | Partial | `test/runner.spec.ts` shows that the deploy command rejects an empty password and the default of the Compose file. The value of the production secret is unknown. The password procedure is not tested with Docker.                                                                                               |
| FR-009: The word lists did not change                        | Met     | The four files from the fixed commits are identical to the files that the earlier script downloaded on 2026-12-24.                                                                                                                                                                                                |

The type check, style check, production build, and full e2e suite (46 tests) pass. The unit suite (478 tests) and the coverage thresholds pass in three of three runs with `--maxWorkers=2 --hookTimeout=60000 --testTimeout=60000`. With the default time limits, most runs stopped with timeouts in the PGlite and word list tests, because other processes used all processors of the computer. The earlier commit had the same timeouts in three of three runs. A slow CI runner can thus prevent a deployment.

### Audit result

| Command             | Before                        | After                        |
| ------------------- | ----------------------------- | ---------------------------- |
| `pnpm audit`        | 16: 5 high, 6 moderate, 5 low | 7: 1 high, 2 moderate, 4 low |
| `pnpm audit --prod` | 0                             | 0                            |

The remaining high-severity result is `GHSA-3r8g-jcqq-3p5j` for `@sveltejs/kit`. It has a fix only in 3.1.1, and it applies to remote functions, which this app does not use. One moderate and two low results for Kit also have a fix only in version 3. The Kit 3 migration is a separate change. The other results are for `esbuild` (through `drizzle-kit`), `cookie` (through Kit), and `minimatch` (through `eslint`).

### Open Work

- [x] **FR-001**: Rename the Docker ignore file, exclude `.env` and `node_modules` in all folders, and add a test for the patterns.
- [x] **FR-001**: Make sure that the Docker build check passes on the pull request.
- [x] **FR-002**: Update `@sveltejs/kit` to 2.70.4 and `devalue` to 5.9.4.
- [x] **FR-003**: Permit the deploy workflow only for this repository and `main`. Add a test that no other workflow uses the runner.
- [ ] **FR-003** (maintainer): Select **Settings → Actions → General → Approval for running fork pull request workflows from contributors → Require approval for all external contributors**.
- [x] **FR-004**: Remove privileged mode, full `sudo`, and the `docker` group from the runner files. Add one deploy command for root.
- [ ] **FR-004** (maintainer): Rebuild the runner immediately before the merge, and do the access check. See `runner/README.md`.
- [ ] **FR-004** (maintainer): Accept the remaining risk of the Docker socket, or move the runner to a separate host.
- [ ] (maintainer): Answer the open question about a shared builder cache.
- [x] **FR-005**: Audit all packages in CI, with exceptions that expire.
- [ ] **FR-005**: Do the Kit 3 migration, and remove the exception for `GHSA-3r8g-jcqq-3p5j` before 2027-03-20. After this date, the audit prevents deployment.
- [x] **FR-006**: Run the application as `node`, and correct the owner of an existing GeoIP volume.
- [x] **FR-006**: Make sure that the Docker build check passes on the pull request.
- [ ] **FR-006** (maintainer): Make sure that the GeoIP download succeeds in production.
- [x] **FR-007**: Reject an empty or default database password in the deploy command, and document the change of a password.
- [ ] **FR-007** (maintainer): Before the merge, make sure that the `POSTGRES_PASSWORD` secret is not empty and not the default. If necessary, do the procedure in `README.md`.
- [x] **FR-008**: Deploy the commit tag with a health check, and keep the previous image.
- [ ] **FR-008** (maintainer): Test the rollback steps with Docker, then remove the note in `README.md`.
- [x] **FR-009**: Use fixed commits and checksums for the word lists. `WORD_LIST_VERSIONS` in `scripts/wordlist-sources.js` supplies the version for specification 009.
- [x] **FR-010**: Start the build and deployment only after the unit, type, style, audit, and e2e checks pass.
- [ ] **FR-010**: Make sure that the workflow operates on GitHub after the merge.
- [ ] **FR-010** (maintainer): The ruleset for `main` has no required status checks. Add `test`, `audit`, `e2e`, and the Docker check, so that a pull request with a failed check cannot merge.
