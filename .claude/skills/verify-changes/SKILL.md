---
name: verify-changes
description: Run the Spelwijsheid checks (style, types, Vitest coverage, audit, Playwright e2e) and correct the usual local failures. Use before you commit, push, or open a pull request, when CI fails, or when pnpm, Chromium, or the test ports do not work on this machine.
---

# Verify changes

## Prepare

1. Work from the repository root. A new worktree has no `node_modules`.
2. If `pnpm` or Chromium does not start and `~/.cache/spelwijsheid-e2e/env.sh` exists, load it in the same shell:
   `. ~/.cache/spelwijsheid-e2e/env.sh`. It adds `pnpm` and the Chromium libraries without root access.
3. Run `HUSKY=0 pnpm install --frozen-lockfile`. This also downloads the word lists into `static/`.

Tests need no Docker and no `.env`. They start PGlite.

## Select the checks

Run the smallest check after each edit. Run the full list before a pull request.

| Change                      | Command                                                             |
| --------------------------- | ------------------------------------------------------------------- |
| One TypeScript module       | `pnpm exec vitest run test/<file>.spec.ts`                          |
| A Svelte component          | `pnpm exec vitest run test/components/<file>.spec.ts`, then the e2e |
| Types, routes, `.svelte`    | `pnpm run check`                                                    |
| A page or a user flow       | `pnpm exec playwright test test-e2e/<file>.spec.ts`                 |
| `package.json` or lock file | `pnpm run check:audit`                                              |

Full list, equal to the `Tests` workflow:

```bash
pnpm run check:style
pnpm run check
pnpm run test:coverage
pnpm run check:audit
pnpm run test:e2e
```

Do not use `pnpm test` in an agent shell. It can start watch mode. Use `vitest run`.

## Correct common failures

- **`check:style` fails:** run `pnpm exec prettier --write <changed files>`. Do not format unrelated files.
- **An e2e port is in use:** a different checkout runs the suite. Set `E2E_APP_PORT=4273 E2E_DB_PORT=5533`.
- **Coverage is below a threshold:** add tests. Never decrease a threshold in `vitest.config.ts`. If coverage increases, increase the threshold as the README describes.
- **An e2e test is unstable:** correct the test or the defect. Do not add retries. Use `openPage()`, `reloadPage()`, and `actAndWaitForPost()` from `test-e2e/helpers.ts`.
- **The audit fails for a package that you did not change:** look for an open Dependabot pull request first. An exception in `.github/audit-exceptions.json` needs the approval of the user.

The Husky hooks run `check:style` before a commit and `pnpm test` before a push. Do not use `--no-verify`.

## Report

Give each command and its result. If a check did not run, give the reason. The pull request title must be a Conventional Commit, because the squash merge uses it.
