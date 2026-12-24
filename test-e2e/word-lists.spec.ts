import { test, expect, type Page } from '@playwright/test';
import { openPage, reloadPage } from './helpers';

const LIST_URL = '**/api/word-lists/**';
const LOCALES = ['en-US', 'en-GB', 'nl-NL'];

/** The routes that download a list, and an element that needs the list. */
const LIST_ROUTES = [
	{ path: '/spelwijze', ready: '.welcome-screen' },
	{ path: '/spelwijze-solver', ready: '.results-section > p' },
	{ path: '/wordle-solver', ready: '.word-card' }
];

const loading = (page: Page) => page.getByText('Downloading the word list');

async function selectDutch(page: Page) {
	await page.getByRole('button', { name: /select language/i }).click();
	await page.getByRole('menuitemradio', { name: 'Nederlands' }).click();
}

test.describe('HTML size', () => {
	const paths = ['/wordle', '/wordle-impossible', '/queens', '/pinpoint'];
	for (const path of [...paths, ...LIST_ROUTES.map((route) => route.path)]) {
		for (const locale of LOCALES) {
			test(`${path} is smaller than 100 KB in ${locale}`, async ({ request }) => {
				// The development server puts the styles in the HTML, so production is smaller.
				const response = await request.get(path, { headers: { cookie: `locale=${locale}` } });
				expect(response.ok()).toBe(true);
				expect((await response.body()).byteLength).toBeLessThan(100_000);
			});
		}
	}
});

for (const { path, ready } of LIST_ROUTES) {
	test.describe(path, () => {
		test('shows a loading state, an error, and the result of a retry', async ({ page }) => {
			let failRequest = () => {};
			const failed = new Promise<void>((resolve) => (failRequest = resolve));
			await page.route(LIST_URL, async (route) => {
				await failed;
				await route.abort();
			});
			await openPage(page, path);
			await expect(loading(page)).toBeVisible();

			failRequest();
			const error = page.getByRole('alert');
			await expect(error).toContainText('did not download');
			await expect(loading(page)).toBeHidden();

			await page.unroute(LIST_URL);
			await error.getByRole('button', { name: 'Try again' }).click();
			await expect(page.locator(ready).first()).toBeVisible();
			await expect(error).toBeHidden();
		});

		test('gets a new list after a deployment changed the version', async ({ page }) => {
			await page.route(LIST_URL, (route) => route.fulfill({ status: 404 }));
			await openPage(page, path);
			await expect(page.getByRole('alert')).toBeVisible();

			await page.unroute(LIST_URL);
			await page.getByRole('button', { name: 'Try again' }).click();
			await expect(page.locator(ready).first()).toBeVisible();
		});

		test('does not use a late list for the old language', async ({ page }) => {
			let releaseEnglish = () => {};
			const released = new Promise<void>((resolve) => (releaseEnglish = resolve));
			let englishDone = () => {};
			const done = new Promise<void>((resolve) => (englishDone = resolve));
			await page.route('**/api/word-lists/*/en-US/**', async (route) => {
				await released;
				// The page possibly stopped this request.
				await route.fulfill({ body: 'zzzz\nzzzzz' }).catch(() => {});
				englishDone();
			});
			await openPage(page, path);
			await expect(loading(page)).toBeVisible();

			const dutchList = page.waitForResponse('**/api/word-lists/*/nl-NL/**');
			await selectDutch(page);
			expect((await dutchList).ok()).toBe(true);
			await expect(page.locator(ready).first()).toBeVisible();
			releaseEnglish();
			await done;
			await expect(page.getByText('zzzzz')).toHaveCount(0);
			await expect(page.locator(ready).first()).toBeVisible();
			await expect(page.getByRole('alert')).toHaveCount(0);
		});
	});
}

test('A second visit downloads zero bytes of the list', async ({ page }) => {
	const transferSizes = () =>
		page.evaluate(() =>
			(performance.getEntriesByType('resource') as PerformanceResourceTiming[])
				.filter((entry) => entry.name.includes('/api/word-lists/'))
				.map((entry) => entry.transferSize)
		);
	await openPage(page, '/spelwijze-solver');
	await expect(loading(page)).toBeHidden();
	const [first] = await transferSizes();
	expect(first).toBeGreaterThan(100_000);

	// The Spelwijze game uses the same list as the solver.
	await openPage(page, '/spelwijze');
	await expect(page.locator('.welcome-screen')).toBeVisible();
	expect(await transferSizes()).toEqual([0]);

	await reloadPage(page);
	await expect(page.locator('.welcome-screen')).toBeVisible();
	expect(await transferSizes()).toEqual([0]);
});

test.describe('Spelwijze solver', () => {
	async function enter(page: Page, letters: string[]) {
		const inputs = page.locator('.input-grid input');
		for (const [i, letter] of letters.entries()) await inputs.nth(i).fill(letter);
	}
	const words = (page: Page) => page.locator('.results-section li');

	test('gives the correct results after a language change', async ({ page }) => {
		await openPage(page, '/spelwijze-solver');
		await enter(page, ['b', 'a', 'n', 'd']);
		await expect(words(page).filter({ hasText: /^\s*band\s*$/ })).toHaveCount(1);
		await expect(words(page).filter({ hasText: 'baan' })).toHaveCount(0);

		await selectDutch(page);
		await expect(words(page).filter({ hasText: /^\s*baan\s*$/ })).toHaveCount(1);
	});

	test('shows the selected sort order to assistive technology', async ({ page }) => {
		await openPage(page, '/spelwijze-solver');
		await page
			.locator('.consent-banner')
			.getByRole('button', { name: /essential/i })
			.click();
		await enter(page, ['b', 'a', 'n', 'd']);
		const sort = page.getByRole('group', { name: 'Sort by' });
		await expect(sort.getByRole('button', { pressed: true })).toHaveText('Length');

		await sort.getByRole('button', { name: 'Alphabetically' }).click();
		await expect(sort.getByRole('button', { pressed: true })).toHaveText('Alphabetically');
		const list = (await words(page).allInnerTexts()).map((word) => word.trim());
		expect(list.length).toBeGreaterThan(1);
		expect(list).toEqual(list.toSorted((a, b) => a.localeCompare(b)));
	});
});
