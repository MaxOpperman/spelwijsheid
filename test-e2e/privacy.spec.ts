import { test, expect, type Page } from '@playwright/test';
import { actAndWaitForPost, openPage, reloadPage } from './helpers';

const banner = (page: Page) => page.getByRole('dialog', { name: /your data/i });

/** Open the page and accept analytics with the banner. */
async function openWithConsent(page: Page): Promise<void> {
	await openPage(page, '/about/you');
	await actAndWaitForPost(page, '/api/device', 'screenW', () =>
		banner(page).getByRole('button', { name: 'Accept all' }).click()
	);
	await reloadPage(page);
	await expect(page.getByText('You allow analytics.')).toBeVisible();
	await expect(page.getByText('Screen Size: 1920x1080')).toBeVisible();
}

test.describe('Privacy controls', () => {
	test('withdraw consent, delete the analytics data, and give consent again', async ({ page }) => {
		await openWithConsent(page);

		await page.getByRole('button', { name: 'Withdraw consent' }).click();
		await expect(page.getByRole('status')).toHaveText('Your choice is saved.');
		await expect(page.getByText('You do not allow analytics.')).toBeVisible();
		await expect(page.getByText('Screen Size: Unknown')).toBeVisible();

		await reloadPage(page);
		await expect(banner(page)).toBeHidden();
		await expect(page.getByText('Screen Size: Unknown')).toBeVisible();

		await page.getByRole('button', { name: 'Allow analytics' }).click();
		await expect(page.getByRole('button', { name: 'Withdraw consent' })).toBeVisible();
		await expect(page.getByText('Screen Size: 1920x1080')).toBeVisible();
	});

	test('count only the visited pages, and not the requests of a game', async ({ page }) => {
		await openWithConsent(page);
		// This game does not end after three guesses.
		await openPage(page, '/wordle-impossible');
		const letters = page.locator('.letter.exact, .letter.close, .letter.missing');
		for (const [index, word] of ['crane', 'slate', 'pound'].entries()) {
			await page.keyboard.type(word);
			await page.keyboard.press('Enter');
			await expect(letters).toHaveCount((index + 1) * 5);
		}
		// The client router opens these pages.
		await page.getByRole('link', { name: 'About', exact: true }).click();
		await page.getByRole('link', { name: 'About You' }).click();
		// The visits are the reload and the game. The server adds the visit of this page while it
		// loads, so the page can also show it.
		const visits = page.getByRole('listitem').filter({ hasText: 'Total Visits:' });
		await expect(visits).toHaveText(/: [23]$/);
	});

	test('show an error if the server does not save the withdrawal', async ({ page }) => {
		await openWithConsent(page);
		await page.route('**/api/consent', (route) => route.fulfill({ status: 500 }));

		await page.getByRole('button', { name: 'Withdraw consent' }).click();

		await expect(page.getByRole('status')).toHaveText(/did not save/);
		await expect(page.getByText('You allow analytics.')).toBeVisible();
	});

	test('delete all data only after confirmation', async ({ page, context }) => {
		await openWithConsent(page);
		const uid = async () => (await context.cookies()).find(({ name }) => name === 'uid')?.value;
		const before = await uid();
		const dialog = page.getByRole('dialog', { name: 'Delete all your data?' });

		await page.getByRole('button', { name: 'Delete all my data' }).click();
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await expect(dialog).toBeHidden();
		expect(await uid()).toBe(before);

		await page.getByRole('button', { name: 'Delete all my data' }).click();
		await dialog.getByRole('button', { name: 'Delete permanently' }).click();
		await expect(page).toHaveURL('/');

		// The visitor is new again.
		await expect(banner(page)).toBeVisible();
		expect(await uid()).not.toBe(before);
	});

	test('show an error if the server does not delete the data', async ({ page }) => {
		await openWithConsent(page);
		await page.route('**/api/user', (route) => route.abort());

		await page.getByRole('button', { name: 'Delete all my data' }).click();
		await page.getByRole('button', { name: 'Delete permanently' }).click();

		await expect(page.getByRole('status')).toHaveText(/did not save/);
		await expect(page).toHaveURL('/about/you');
	});
});

test.describe('Late session response', () => {
	test('does not replace a consent or theme choice of the visitor', async ({ page }) => {
		let release = () => {};
		const released = new Promise<void>((resolve) => (release = resolve));
		await page.route('**/api/session', async (route) => {
			// Get the state before the choices, and deliver it after them.
			const response = await route.fetch();
			await released;
			await route.fulfill({ response });
		});
		await page.goto('/');
		await expect(banner(page)).toBeVisible();

		await actAndWaitForPost(page, '/api/consent', 'analytics', () =>
			banner(page).getByRole('button', { name: 'Essential only' }).click()
		);
		await actAndWaitForPost(page, '/api/preferences', 'darkMode', () =>
			page.getByRole('button', { name: 'Toggle dark mode' }).click()
		);
		release();

		await expect(page.locator('html')).toHaveAttribute('data-app-ready', 'true');
		await expect(banner(page)).toBeHidden();
		await expect(page.locator('html')).toHaveClass(/\bdark\b/);

		await page.unroute('**/api/session');
		await reloadPage(page);
		await expect(banner(page)).toBeHidden();
		await expect(page.locator('html')).toHaveClass(/\bdark\b/);
	});
});
