import { defineConfig, devices } from '@playwright/test';

// Set these variables to run the suite at the same time as a different checkout.
const DB_PORT = Number(process.env.E2E_DB_PORT ?? 5433);
const APP_PORT = Number(process.env.E2E_APP_PORT ?? 4173);
const DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`;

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
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: [
		{
			command: 'node test-e2e/db-server.mjs',
			port: DB_PORT,
			reuseExistingServer: false,
			timeout: 60_000,
			env: { E2E_DB_PORT: String(DB_PORT) }
		},
		{
			command: `pnpm exec vite dev --host 127.0.0.1 --port ${APP_PORT} --strictPort`,
			url: `http://127.0.0.1:${APP_PORT}`,
			reuseExistingServer: !process.env.CI,
			timeout: 120_000,
			env: { DATABASE_URL, DATABASE_POOL_MAX: '1', NODE_ENV: 'development' }
		}
	]
});
