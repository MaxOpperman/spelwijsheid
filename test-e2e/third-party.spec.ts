import { readdirSync } from 'fs';
import { dirname, posix } from 'path';
import { fileURLToPath } from 'url';
import { test, expect, type Page } from '@playwright/test';
import { actAndWaitForPost, openPage } from './helpers';

const ROUTES_DIR = fileURLToPath(new URL('../src/routes', import.meta.url));

/** The path of each page in `src/routes`, so the test also includes new pages. */
const routes = readdirSync(ROUTES_DIR, { recursive: true, encoding: 'utf-8' })
	.map((file) => file.replaceAll('\\', '/'))
	.filter((file) => posix.basename(file) === '+page.svelte')
	.map((file) => (dirname(file) === '.' ? '/' : `/${dirname(file)}`))
	.sort();

/** Record each request of the page to a different origin. */
function recordThirdParties(page: Page, origin: string): string[] {
	const urls: string[] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (/^https?:$/.test(url.protocol) && url.origin !== origin) urls.push(request.url());
	});
	return urls;
}

test.describe('Third parties', () => {
	test('include all routes in this test', () => {
		expect(routes).toContain('/');
		expect(routes).toContain('/about/you');
		expect(routes.length).toBeGreaterThan(10);
	});

	for (const route of routes) {
		test(`get no request from ${route} without consent`, async ({ page, baseURL }) => {
			const thirdParties = recordThirdParties(page, new URL(baseURL!).origin);
			await openPage(page, route);
			await expect(page.getByRole('dialog')).toBeVisible();
			// The icon fonts load after the styles.
			await page.evaluate(() => document.fonts.ready.then(() => undefined));
			expect(thirdParties).toEqual([]);
		});
	}

	test('get no request from the data page with consent', async ({ page, baseURL }) => {
		const thirdParties = recordThirdParties(page, new URL(baseURL!).origin);
		await openPage(page, '/about/you');
		await actAndWaitForPost(page, '/api/consent', 'analytics', () =>
			page.getByRole('button', { name: 'Accept all' }).click()
		);
		await openPage(page, '/about/you');
		await expect(page.getByText('You allow analytics.')).toBeVisible();
		expect(thirdParties).toEqual([]);
	});
});

test.describe('Local icons', () => {
	test('show the icon font and the flags', async ({ page }) => {
		await openPage(page, '/queens/how-to-play');

		for (const [selector, font] of [
			['.fa-github', '400 16px "Font Awesome 6 Brands"'],
			['.fa-arrow-left', '900 16px "Font Awesome 6 Free"']
		]) {
			await expect(page.locator(selector)).toBeVisible();
			await expect
				.poll(() =>
					page.evaluate(
						(name) => document.fonts.load(name, '\uf09b\uf060').then((faces) => faces.length),
						font
					)
				)
				.toBe(1);
		}

		const flag = page.locator('.lang-trigger .fi');
		await expect(flag).toBeVisible();
		await expect(flag).toHaveCSS('background-image', /us|svg/);
		// The style of the language menu makes the flag round.
		const box = await flag.boundingBox();
		expect(box!.width).toBeCloseTo(box!.height, 0);
	});
});
