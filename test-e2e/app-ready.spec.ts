import { test, expect } from '@playwright/test';

// The other tests use this signal before their first action.
test.describe('App ready signal', () => {
	test('is absent until the session response is applied', async ({ page }) => {
		let releaseSession = () => {};
		const sessionReleased = new Promise<void>((resolve) => (releaseSession = resolve));
		await page.route('**/api/session', async (route) => {
			await sessionReleased;
			await route.continue();
		});

		const sessionRequest = page.waitForRequest('**/api/session');
		await page.goto('/');
		await sessionRequest;
		await expect(page.locator('html')).not.toHaveAttribute('data-app-ready');

		releaseSession();
		await expect(page.locator('html')).toHaveAttribute('data-app-ready', 'true');
	});

	for (const [name, status] of [
		['an error', 500],
		['no connection', null]
	] as const) {
		test(`is present when the session request gets ${name}`, async ({ page }) => {
			await page.route('**/api/session', (route) =>
				status ? route.fulfill({ status }) : route.abort()
			);
			await page.goto('/');
			await expect(page.locator('html')).toHaveAttribute('data-app-ready', 'true');
		});
	}
});
