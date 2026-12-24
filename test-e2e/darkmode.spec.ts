import { test, expect } from '@playwright/test';
import { actAndWaitForPost, openPage, reloadPage } from './helpers';

test.describe('Dark mode', () => {
	test('toggles and persists the theme across a reload', async ({ page }) => {
		await openPage(page, '/');

		const html = page.locator('html');
		const startedDark = await html.evaluate((el) => el.classList.contains('dark'));
		// Wait until the server stores the preference before the reload. If not,
		// hooks.server.ts sends the theme cookie with the old database value.
		await actAndWaitForPost(page, '/api/preferences', 'darkMode', () =>
			page.getByRole('button', { name: 'Toggle dark mode' }).click()
		);

		if (startedDark) {
			await expect
				.poll(() => page.locator('html').evaluate((el) => el.classList.contains('dark')))
				.toBe(false);
		} else {
			await expect
				.poll(() => page.locator('html').evaluate((el) => el.classList.contains('dark')))
				.toBe(true);
		}

		// The theme cookie is written client-side; reload should preserve it
		// (applied pre-paint by the inline script in app.html).
		await reloadPage(page);
		if (startedDark) {
			await expect(html).not.toHaveClass(/\bdark\b/);
		} else {
			await expect(html).toHaveClass(/\bdark\b/);
		}
	});
});
