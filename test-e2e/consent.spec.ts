import { test, expect } from '@playwright/test';
import { actAndWaitForPost, openPage, reloadPage } from './helpers';

// Each test gets a fresh browser context (no cookies) → a brand-new user, so
// the consent banner should appear until a choice is persisted server-side.
test.describe('Cookie consent', () => {
	test('shows the consent banner to a new visitor', async ({ page }) => {
		await openPage(page, '/');
		const banner = page.getByRole('dialog', { name: /your data|gegevens|cookies/i });
		await expect(banner).toBeVisible();
		await expect(banner.getByRole('button', { name: 'Essential only' })).toBeVisible();
		await expect(banner.getByRole('button', { name: 'Accept all' })).toBeVisible();
	});

	test('remembers the choice across a reload (persisted server-side)', async ({ page }) => {
		await openPage(page, '/');
		const banner = page.getByRole('dialog', { name: /your data|gegevens|cookies/i });
		// Wait until the server stores the choice before the reload.
		await actAndWaitForPost(page, '/api/consent', 'analytics', () =>
			banner.getByRole('button', { name: 'Essential only' }).click()
		);
		await expect(banner).toBeHidden();
		await reloadPage(page);

		// The /api/session bootstrap should report the decision → no banner.
		await expect(page.getByRole('dialog', { name: /your data|gegevens|cookies/i })).toBeHidden();
	});
});
