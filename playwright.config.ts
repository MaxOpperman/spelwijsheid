import { defineConfig, devices } from '@playwright/test';

// Set these variables to run the suite at the same time as a different checkout.
const DB_PORT = Number(process.env.E2E_DB_PORT ?? 5433);
const APP_PORT = Number(process.env.E2E_APP_PORT ?? 4173);
// The production build has its own server and database, because `vite dev` differs in the
// Content Security Policy and in the headers of static files.
const PRODUCTION_DB_PORT = DB_PORT + 1000;
const PRODUCTION_APP_PORT = APP_PORT + 1000;
const PRODUCTION_ORIGIN = `http://localhost:${PRODUCTION_APP_PORT}`;
const getDatabaseUrl = (port: number) => `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;

export default defineConfig({
	testDir: './test-e2e',
	testMatch: '**/*.spec.ts',
	fullyParallel: false,
	workers: 1,
	// A retry hides an unstable test. Correct the test or the defect instead.
	retries: 0,
	forbidOnly: !!process.env.CI,
	reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
	use: {
		baseURL: `http://localhost:${APP_PORT}`,
		trace: 'retain-on-failure'
	},
	projects: [
		{
			name: 'chromium',
			testIgnore: '**/production.spec.ts',
			use: { ...devices['Desktop Chrome'] }
		},
		{
			name: 'production',
			testMatch: ['**/production.spec.ts', '**/csp.spec.ts'],
			use: { ...devices['Desktop Chrome'], baseURL: PRODUCTION_ORIGIN }
		}
	],
	webServer: [
		{
			command: 'node test-e2e/db-server.mjs',
			port: DB_PORT,
			reuseExistingServer: false,
			timeout: 60_000,
			env: { E2E_DB_PORT: String(DB_PORT) }
		},
		{
			command: 'node test-e2e/db-server.mjs',
			port: PRODUCTION_DB_PORT,
			reuseExistingServer: false,
			timeout: 60_000,
			env: { E2E_DB_PORT: String(PRODUCTION_DB_PORT) }
		},
		{
			// The variables have the same values as in docker-compose.yml.
			command: 'pnpm exec vite build && node scripts/server.js',
			url: `http://127.0.0.1:${PRODUCTION_APP_PORT}/robots.txt`,
			reuseExistingServer: false,
			timeout: 240_000,
			env: {
				DATABASE_URL: getDatabaseUrl(PRODUCTION_DB_PORT),
				DATABASE_POOL_MAX: '1',
				NODE_ENV: 'production',
				PORT: String(PRODUCTION_APP_PORT),
				ORIGIN: PRODUCTION_ORIGIN,
				BODY_SIZE_LIMIT: '64K',
				ADDRESS_HEADER: '',
				XFF_DEPTH: '1'
			}
		},
		{
			command: `pnpm exec vite dev --host 127.0.0.1 --port ${APP_PORT} --strictPort`,
			url: `http://127.0.0.1:${APP_PORT}`,
			reuseExistingServer: !process.env.CI,
			timeout: 120_000,
			env: {
				DATABASE_URL: getDatabaseUrl(DB_PORT),
				DATABASE_POOL_MAX: '1',
				NODE_ENV: 'development'
			}
		}
	]
});
