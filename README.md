# Spelwijsheid

This app contains some games that I like to play and some that I was eager to program. Currently the games are:

- Wordle
- Impossible Wordle (adverse choosing of words while you guess)
- Spelwijze (Volkskrant App Game)
- N-Queens (LinkedIn Game)
- Pinpoint (LinkedIn Game)

## Solvers

Because I am not always the best at finding the correct answer I have created some solvers as well for these games.

## Language Support

The app now supports multiple languages with locale-specific word lists:

- **Dutch (nl-NL)**: Uses the [OpenTaal wordlist](https://github.com/OpenTaal/opentaal-wordlist) with support for the Dutch 'ij' digraph
- **English (US & GB)**: Uses distinct dictionaries from [wooorm/dictionaries](https://github.com/wooorm/dictionaries) with regional spelling variations
  - **en-US**: American English spellings (e.g., "color")
  - **en-GB**: British English spellings (e.g., "colour")

Game state (progress, statistics, saved games) is maintained separately per locale, and the ij digraph handling is automatically disabled for English locales where it's not applicable.

### Word list delivery

The HTML contains no word lists. The browser downloads the list for its language from `/api/word-lists/<name>/<locale>/<version>`:

- `solver` contains the words with accents for the Spelwijze game and solver. The browser calculates the form without accents.
- `wordle-solver` contains the words for all word lengths in the Wordle solver. The answers of the Wordle games stay on the server.

The version contains the upstream version from `scripts/wordlist-sources.js` and a hash of the calculated list. Thus, the URL changes when the dictionary or the filter code changes the list, and the browser can keep a list for one year. The server calculates and compresses each list one time for each process, and keeps only the compressed copy. A word list request uses no session, database, or analytics.

### Compression

The app supplies gzip compression. A reverse proxy does not have to do it:

- `adapter-node` compresses the static and prerendered files during the build.
- `src/lib/server/word-lists.ts` compresses the word lists.
- `src/lib/server/compression.ts` compresses the other text responses, such as HTML and JSON.

## Data storage & privacy

Player progress, preferences and statistics are persisted **server-side in PostgreSQL** (via [Drizzle ORM](https://orm.drizzle.team/) + `pg`). Each visitor is identified by a random UUID stored in an `httpOnly` cookie; the session is bootstrapped client-side through `/api/session`. The server adds a user and sets this cookie only when it must store data, for example after the first guess, a preference, or a consent decision. A visitor who only reads pages gets no user, and an unknown path does not add one.

- **Consent-first analytics** — a cookie-consent banner is shown to new visitors. Only functional storage is enabled by default: preferences, game progress, results and play streaks. Optional analytics are stored only after the visitor opts in: visits, referrer, IP address, internet provider, country, region, and browser and device information. The single list of analytics fields is `ANALYTICS_FIELDS` in `src/lib/server/analytics-fields.ts`. Each analytics write checks the consent in its own SQL statement.
- **Withdrawal and deletion** — on `/about/you`, a visitor can change the consent at any time. Withdrawal deletes all analytics data immediately. A visitor can also delete the user row, game states, results and session.
- **Retention** — the server deletes analytics data 365 days after the consent decision. The consent then ends, and the banner asks again. The server also deletes a user that has no analytics consent, no saved game and no result after 30 days without a visit, and it deletes identities without members. It deletes a Pinpoint game after 24 hours. See [Retention task](#retention-task).
- **No third parties** — the app hosts its fonts, icons and flags. The browser sends no request to a different host.
- **Cross-device linking** — with analytics consent, instances (different browsers, devices or cookie resets) that look like the same person are heuristically grouped under a shared identity for analytics and to sync preferences. Matching uses a salted device fingerprint (strong) or the same IP plus matching OS/browser/device type (weak); preferences propagate only on strong matches. Withdrawing analytics consent immediately unlinks the instance. In production, the app does not calculate fingerprints if `FINGERPRINT_SALT` is empty or has a public default value. It then logs one warning.
- **Geolocation** — IP addresses are resolved to a country and a region using MaxMind's [GeoLite2-City](https://dev.maxmind.com/geoip/geolite2-free-geolocation-data) database. The database is auto-downloaded at container startup by `scripts/download-geoip.js` when MaxMind credentials are provided; without credentials, location fields simply stay empty. The app does not read or store the city, postal code or coordinates.
- **Write limits** — to stop abuse, the server counts the write requests of each session and each IP address. These counts are only in the memory of the process. The app does not store or log them, and removes each count when the client has its full limit again. See [Request limits](#request-limits).
- **Migrations** — the schema lives in `src/lib/server/db/schema.ts`; SQL migrations are generated into `./drizzle` and applied at startup by `scripts/migrate.js`.

## Svelte

This app is programmed in Svelte to broaden my experience with frameworks. A small sidenote is that I took some shortcuts with Claude Sonnet 4 / 4.5 but who doesn't nowadays :D

## Local development

### Prerequisites

- **Node.js** 24+ (the project is developed on Node 25)
- **Docker** (optional, but the easiest way to run a local PostgreSQL instance)

### 1. Install dependencies

Assuming you have [pnpm](https://pnpm.io/installation) installed:

```bash
pnpm install
```

> The `preinstall` hook runs `scripts/download-wordlist.js` to fetch the locale word lists into `static/`. The version of each list is fixed. See [`scripts/README.md`](scripts/README.md).

### 2. Configure environment variables

Copy the example file and adjust the values:

```bash
cp .env.example .env
```

| Variable                  | Required       | Default                                   | Description                                                                                                                            |
| ------------------------- | -------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | Yes            | –                                         | PostgreSQL connection string used by the server-side user store.                                                                       |
| `DATABASE_POOL_MAX`       | No             | `pg` default (10)                         | Optional cap on the connection-pool size. Used by the E2E harness (set to `1`).                                                        |
| `MAXMIND_ACCOUNT_ID`      | No             | –                                         | MaxMind account ID; enables auto-download of the GeoLite2 database.                                                                    |
| `MAXMIND_LICENSE_KEY`     | No             | –                                         | MaxMind license key. Leave blank to disable geolocation.                                                                               |
| `GEOIP_DB_PATH`           | No             | `/app/geoip/GeoLite2-City.mmdb`           | Path where the GeoLite2 database is read/written. Set a writable local path for non-Docker runs.                                       |
| `FINGERPRINT_SALT`        | No             | `spelwijsheid-fp` (not in production)     | Secret salt for device fingerprints used to group a person's instances. Without a secret value, production calculates no fingerprints. |
| `OLLAMA_API_URL`          | No             | `http://localhost:11434`                  | Base URL of the Ollama API (used by AI-powered games).                                                                                 |
| `OLLAMA_MODEL`            | No             | `gpt-oss`                                 | Ollama model used for generation.                                                                                                      |
| `PINPOINT_MAX_CONCURRENT` | No             | `2`                                       | The maximum number of Pinpoint generations at the same time, for all visitors.                                                         |
| `PINPOINT_MAX_QUEUE`      | No             | `10`                                      | The maximum number of Pinpoint generations that wait. Above it, the visitor sees a message.                                            |
| `ORIGIN`                  | In production  | `http://localhost:<HOST_PORT>` in Compose | The public address in the browser, for example `https://example.com`. SvelteKit rejects a form from a different origin with HTTP 403.  |
| `BODY_SIZE_LIMIT`         | No             | `64K` in Compose                          | The maximum size of a request body. The suffixes `K` and `M` are permitted. Smaller limits apply to each route.                        |
| `ADDRESS_HEADER`          | Behind a proxy | –                                         | The header with the client IP address. See [Reverse proxy](#reverse-proxy).                                                            |
| `XFF_DEPTH`               | Behind a proxy | `1`                                       | The number of trusted proxies that add an address to `X-Forwarded-For`.                                                                |

The production server reads the last four variables. `pnpm dev` ignores them.

### 3. Start a PostgreSQL database

You can use Docker or a native PostgreSQL installation.

#### Option A — Docker (quickest)

Start just the `db` service from the compose file:

```bash
docker compose up -d db
```

This launches `postgres:17-alpine` on port `5432` with the default credentials (user `spelwijsheid_user`, password `spelwijsheid_password`, database `spelwijsheid`), matching the `DATABASE_URL` in `.env.example`.

#### Option B — Native PostgreSQL (no Docker)

Install PostgreSQL 14+ via your platform's package manager ([postgresql.org/download](https://www.postgresql.org/download/)), for example:

- **Windows** — the [EDB installer](https://www.postgresql.org/download/windows/) or `winget install PostgreSQL.PostgreSQL`
- **macOS** — `brew install postgresql@17 && brew services start postgresql@17`
- **Linux (Debian/Ubuntu)** — `sudo apt install postgresql && sudo service postgresql start`

Then create a matching role and database (run `psql` as a superuser, e.g. `sudo -u postgres psql` on Linux or `psql -U postgres` on Windows/macOS):

```sql
CREATE ROLE spelwijsheid_user WITH LOGIN PASSWORD 'spelwijsheid_password';
CREATE DATABASE spelwijsheid OWNER spelwijsheid_user;
-- On PostgreSQL 15+ the `public` schema is locked down by default, so grant the
-- role ownership/privileges it needs to create tables and run migrations:
\connect spelwijsheid
GRANT ALL ON SCHEMA public TO spelwijsheid_user;
ALTER SCHEMA public OWNER TO spelwijsheid_user;
```

> If you created the database with a different owner (so migrations fail with
> `permission denied for database ...`), grant privileges to your role instead:
>
> ```sql
> ALTER DATABASE spelwijsheid OWNER TO spelwijsheid_user;
> \connect spelwijsheid
> GRANT ALL ON SCHEMA public TO spelwijsheid_user;
> ALTER SCHEMA public OWNER TO spelwijsheid_user;
> ```

Update `DATABASE_URL` in `.env` if you chose a different host, port, user, password or database name:

```
DATABASE_URL=postgres://spelwijsheid_user:spelwijsheid_password@localhost:5432/spelwijsheid
```

### 4. Apply database migrations

```bash
pnpm run db:migrate
```

Related Drizzle commands:

- `pnpm run db:generate` — generate a new migration after editing `schema.ts`
- `pnpm run db:push` — push the schema directly to the database (handy for quick local iteration)

### 5. (Optional) Download the GeoLite2 database

With MaxMind credentials set in `.env`:

```bash
pnpm run download:geoip
```

The script skips gracefully when credentials are missing or the local database is fresh (< 7 days old).

### 6. Run the dev server

```bash
pnpm run dev
```

The app is served at `http://localhost:5173` by default.

## Testing

The project ships with a full test pyramid.

```bash
# Unit + integration tests (Vitest)
pnpm test

# Unit + integration tests with a coverage report
pnpm run test:coverage

# End-to-end tests (Playwright)
pnpm run test:e2e
```

- **Unit tests** cover pure helpers such as user-agent parsing, client-IP resolution and the GeoLite2 tar extractor.
- **Component tests** in `test/components/` mount Svelte components in jsdom and check their states, keyboard operation, and focus.
- **Integration tests** exercise the storage layer and API endpoints against a **real PostgreSQL** running in-process via [PGlite](https://pglite.dev/) — no Docker required.
- **End-to-end tests** drive the app in Chromium via [Playwright](https://playwright.dev/), backed by a PGlite instance exposed over TCP. Install the browser once with `npx playwright install chromium`.

### Coverage

`pnpm run test:coverage` measures all TypeScript files in `src/`, also the files that no test imports. The HTML report is in `coverage/index.html`. In CI, the `Tests` workflow shows the totals in the job summary and uploads the report as an artifact.

The command fails if the coverage is below the thresholds in `vitest.config.ts`. The thresholds are the measured values, rounded down to a full percent. The target is 100%, as `AGENTS.md` requires. When you add tests:

1. Run `pnpm run test:coverage` and read the "Coverage summary".
2. Round each value down to a full percent.
3. Increase the related threshold in `vitest.config.ts` in the same pull request. Never decrease a threshold.

The thresholds do not include Svelte markup. Use component and end-to-end tests for markup.

### End-to-end test rules

- Open and reload pages with `openPage()` and `reloadPage()` from `test-e2e/helpers.ts`. They wait for `data-app-ready` on `<html>`. The root layout sets this attribute after hydration and after it applies the session response.
- Use `actAndWaitForPost()` when an action must store data on the server. It creates the response waiter before the action.
- The suite does not use retries. If a test is unstable, correct the test or the defect.

Set these variables to use different ports, for example when two checkouts run the suite at the same time:

| Variable       | Default | Description                |
| -------------- | ------- | -------------------------- |
| `E2E_APP_PORT` | `4173`  | Port of the app server.    |
| `E2E_DB_PORT`  | `5433`  | Port of the test database. |

The suite uses two servers. The development server uses these ports. The production build has its own database, and uses these ports plus 1000. The `production` project runs `production.spec.ts` and `csp.spec.ts` with that build.

Additional quality checks:

```bash
pnpm run check        # svelte-check type checking
pnpm run check:style  # prettier + eslint
pnpm run check:audit  # vulnerable packages
```

### Dependency audit

`pnpm run check:audit` examines all packages, because the build bundles `devDependencies` such as SvelteKit into the server. It fails for each advisory with a severity of high or critical. CI runs it for each pull request and before each deployment.

If you cannot update a package, add an exception to `.github/audit-exceptions.json`:

| Field     | Description                                                                      |
| --------- | -------------------------------------------------------------------------------- |
| `id`      | The GitHub advisory ID.                                                          |
| `package` | The name of the vulnerable package.                                              |
| `reason`  | The reason that the advisory does not apply, and the condition for the removal.  |
| `expires` | The last day (UTC) of the exception, a maximum of 90 days from the current date. |

After the last day, the check fails, and thus also prevents deployment. Update the package, or examine the reason again before you set a new date.

## Deployment

### Docker Compose (Local)

The application runs on port 3000 by default. Set `HOST_PORT` to use a different port.

```bash
docker-compose up -d
```

The app will be available at `http://localhost:3000`. Use this address, because the forms accept only the address in `ORIGIN`. If you open the app at a different address, for example `http://127.0.0.1:3000` or the address of your computer on the network, set `ORIGIN` to that address. Also set `ORIGIN` if `HOST_PORT` contains an IP address.

The compose stack also starts a `postgres:17-alpine` database (with a persistent `db-data` volume). On startup the app container automatically applies pending migrations and, when `MAXMIND_ACCOUNT_ID` / `MAXMIND_LICENSE_KEY` are provided, downloads the GeoLite2 database into the `geoip-data` volume before serving traffic.

The application runs as the `node` user (1000), without root privileges. The `geoip-permissions` service starts first, gives the files in the `geoip-data` volume to this user, and stops. Thus a volume from an earlier version needs no manual step.

The Compose file has a published default database password. Use it only on your own computer. For all other use, see [Database password](#database-password).

### Retention task

The Node process of the app runs the retention task when the production server starts, and then every 12 hours. It needs no cron job, extra container or variable. Each run writes one line with the number of deleted records to the log, for example `Retention task: 2 expired, 5 inactive, 1 empty identities.`

- The task is in `src/lib/server/data-lifecycle.ts`. `init` in `src/hooks.server.ts` starts it.
- It does not start during the build, the unit tests, `pnpm dev` or the e2e tests. `pnpm preview` and `node scripts/server.js` start it.
- Each step selects only the rows that break a rule, so it is safe to run it many times or in more than one process.
- If a run fails, the app writes an error to the log and tries again at the next interval.

### Reverse proxy

By default, the server uses the address of the network connection as the client IP address, and ignores forwarded headers. A client can write any value in such a header.

Behind a reverse proxy, that address is the address of the proxy. Set these variables:

- `ADDRESS_HEADER`: the header that your proxy sets, for example `x-forwarded-for`.
- `XFF_DEPTH`: the number of trusted proxies between the visitor and the app. The server counts from the right, because a client can add values on the left.

Set `ADDRESS_HEADER` only if visitors cannot reach the app without the proxy. If they can, they can choose their address.

If the server gets a forwarded header but `ADDRESS_HEADER` is empty, it writes one warning to the log. All visitors then share the limits for one address, and the app stores no IP address in the analytics data. If the header is set but a request does not contain it, all such requests also share one limit.

### Request limits

The server replies with HTTP 429 and `Retry-After` to a write request above a limit. The values are in `src/lib/server/rate-limit.ts`:

| Client                          | At the same time | Continuously   |
| ------------------------------- | ---------------- | -------------- |
| Session                         | 100              | 5 each second  |
| IP address (IPv6: a /64 prefix) | 1000             | 50 each second |
| IP address, without a user      | 200              | 1 each second  |

The limits are in the memory of the process. They are correct for one app instance, which is the number in `docker-compose.yml`. More instances need a shared store.

### Security headers

`scripts/server.js` starts the production build. It adds the headers in `scripts/security-headers.js` to each response, also to static and prerendered files. `node build/index.js` does not do that.

`svelte.config.js` defines the Content Security Policy. It permits only the scripts of the app, with a nonce or a hash. Inline `style` attributes are permitted (`style-src-attr`), because the components use them for values such as the board size. They cannot start a script. Style elements need a nonce or a hash. If you update `@neoconfetti/svelte` and its style changes, `test-e2e/csp.spec.ts` fails: change the hash in `svelte.config.js`.

### Self-Hosted with GitHub Actions

See [`runner/README.md`](runner/README.md) for instructions on setting up a self-hosted GitHub Actions runner. You can customize the host port by setting the `HOST_PORT` GitHub repository secret in your repository settings.

A push to `main` starts the deploy workflow. The workflow does these steps for the same commit:

1. It runs the style, type, unit, audit, and e2e checks. If one fails, it stops.
2. It builds the image and publishes it with the commit hash as the tag.
3. It deploys that image, and waits until the health check passes.

#### Public address

The deploy command stops if the `ORIGIN` secret is empty or is not valid. The running application does not change. Set it to the address that visitors see in the browser: the protocol, the host name, and the port if it is not the default. Do not add a path or a `/` at the end.

These secrets are optional: `BODY_SIZE_LIMIT`, `ADDRESS_HEADER`, `XFF_DEPTH`, `PINPOINT_MAX_CONCURRENT`, and `PINPOINT_MAX_QUEUE`. If the app is behind a reverse proxy, set `ADDRESS_HEADER` and `XFF_DEPTH`. See [Reverse proxy](#reverse-proxy).

#### Database password

The deploy command stops if the `POSTGRES_PASSWORD` secret is empty or has the default value. The running application does not change.

PostgreSQL uses `POSTGRES_PASSWORD` only when it makes a new database volume. A new secret does not change the password in an existing database, and the application then cannot log in. Change the two values together:

1. Make sure that no deployment is in progress.
2. Make a new password with `openssl rand -hex 32`. Use only letters and digits, because the password is part of a URL.
3. On the host, make a backup. If you use a different `POSTGRES_USER` or `POSTGRES_DB`, change the names in the commands of this procedure.

   ```bash
   docker exec spelwijsheid-db-1 pg_dump -U spelwijsheid_user -Fc spelwijsheid > spelwijsheid.dump
   ```

4. Change the password in the database. The command asks for the new password. From this moment until step 6 is complete, new database connections of the application fail.

   ```bash
   docker exec -it spelwijsheid-db-1 psql -U spelwijsheid_user -d spelwijsheid -c '\password'
   ```

5. Set the `POSTGRES_PASSWORD` repository secret to the same password.
6. Start the deploy workflow. Make sure that it passes, and that the application shows its earlier data.

To go back, do step 4 again with the earlier password. Do not remove the `db-data` volume, because it contains all user data.

#### Rollback

> These steps are not tested with Docker.

The deploy command keeps the last healthy image and the one before it on the host, with the local tags `deployed` and `previous`. The registry keeps the image of each deployed commit. To deploy an earlier commit without a build:

1. Find the full hash of the last good commit in **Actions → Deploy to Self-Hosted Server**.
2. Compare the `drizzle/` folder of the two commits. A rollback does not undo a database migration. Continue only if the earlier version can operate with the current database schema. The versions from before migration `0005` cannot read a game in the current format of `game_states`: Wordle then returns HTTP 500 for a player with a saved game.
3. Select **Run workflow** on the `main` branch, and enter the hash in `rollback_commit`. The workflow does no checks and no build.
4. Make sure that the deploy job passes, and that the application operates correctly.
5. Revert the defective commit on `main`. If you do not, the next push to `main` deploys it again.

If a deployment fails its health check, the workflow fails and does not go back automatically. To see the cause, run `docker logs spelwijsheid-spelwijsheid-1` on the host. Do not copy the logs to a public location.

### AI-powered games (Ollama)

Some games generate content at runtime by calling a local [Ollama](https://ollama.com) instance.

Configure the connection via environment variables (copy `.env.example` to `.env` on your runner):

| Variable         | Default                  | Description                      |
| ---------------- | ------------------------ | -------------------------------- |
| `OLLAMA_API_URL` | `http://localhost:11434` | Base URL of the Ollama API       |
| `OLLAMA_MODEL`   | `gpt-oss`                | Model name to use for generation |

The app limits the number of generations with `PINPOINT_MAX_CONCURRENT` and `PINPOINT_MAX_QUEUE`, because one generation can use the AI service for some minutes.

**Session security** — the server stores the generated puzzle in the table `game_states`, so an active game continues after a restart of the server. The browser gets the answer only after the end of the game. A game expires after 24 hours, and the retention task deletes it. The progress of a generation is only in memory: after a restart, the player must start the generation again. See `src/routes/pinpoint/game-store.ts`.

**Fuzzy answer matching** — user input is compared against the correct answer using Levenshtein edit distance. Tolerance scales with answer length (0 for <= 4 chars, 1 for 5-7, 2 for 8+).

## Future work

If you have ideas: [create an issue](https://github.com/MaxOpperman/spelwijsheid/issues/new).
