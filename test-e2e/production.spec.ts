import { test, expect } from '@playwright/test';
import { actAndWaitForPost, openPage, reloadPage, routes } from './helpers';

// These tests use the production build with the variables of docker-compose.yml.

const HEADERS = [
	'content-security-policy',
	'permissions-policy',
	'referrer-policy',
	'x-content-type-options',
	'x-frame-options'
];

test('Each response has the security headers', async ({ request }) => {
	const paths = [
		...routes,
		'/robots.txt',
		'/favicon.svg',
		'/_app/version.json',
		'/api/session',
		'/about/',
		'/unknown',
		'/.env',
		'/%E0%A4%A'
	];
	for (const path of paths) {
		const response = await request.get(path, { maxRedirects: 0 });
		expect(Object.keys(response.headers()), path).toEqual(expect.arrayContaining(HEADERS));
		expect(response.headers()['content-security-policy'], path).toContain("frame-ancestors 'none'");
		if (response.headers()['content-type']?.startsWith('text/html') && response.ok()) {
			// A prerendered page has its policy for scripts in the document.
			const policy = response.headers()['content-security-policy'] + (await response.text());
			const [, scripts] = /script-src ([^;]*)/.exec(policy)!;
			expect(scripts, path).toMatch(/sha256-|nonce-/);
			expect(scripts, path).not.toContain('unsafe-inline');
		}
	}
});

test('A visitor who only reads pages gets no cookie with an identifier', async ({
	page,
	context
}) => {
	for (const route of routes) await openPage(page, route);
	// Leave the last game page, because the games save when they close.
	await openPage(page, '/queens');
	await openPage(page, '/');
	const names = (await context.cookies()).map(({ name }) => name);
	expect(names).not.toContain('uid');
	expect(names).not.toContain('theme');
});

test('Wordle accepts a guess over local HTTP and keeps it', async ({ page, context }) => {
	await openPage(page, '/wordle');
	await page.keyboard.type('crane');
	await page.keyboard.press('Enter');
	const letters = page.locator('.letter.exact, .letter.close, .letter.missing');
	await expect(letters).toHaveCount(5);
	expect((await context.cookies()).map(({ name }) => name)).toContain('uid');
	const patterns = () => letters.evaluateAll((all) => all.map((letter) => letter.className));
	const before = await patterns();
	await reloadPage(page);
	await expect(letters).toHaveCount(5);
	expect(await patterns()).toEqual(before);
});

test('Wordle shows a message above the write limit, and continues after it', async ({ page }) => {
	await openPage(page, '/wordle');
	const letters = page.locator('.letter.exact, .letter.close, .letter.missing');
	await page.keyboard.type('crane');
	await page.keyboard.press('Enter');
	await expect(letters).toHaveCount(5);

	const statuses = await page.evaluate(async () => {
		const body = JSON.stringify({ soundEnabled: true });
		const send = () => fetch('/api/preferences', { method: 'POST', body });
		const responses = await Promise.all(Array.from({ length: 200 }, send));
		return responses.map(({ status, headers }) => [status, headers.get('retry-after')]);
	});
	expect(statuses).toContainEqual([200, null]);
	expect(statuses).toContainEqual([429, '1']);

	// The reply to the form is the reply of the server above the limit.
	await page.route('**/wordle?/enter', (route) =>
		route.fulfill({
			status: 429,
			headers: { 'retry-after': '1' },
			json: { type: 'failure', status: 429 }
		})
	);
	await page.keyboard.type('slate');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('alert')).toHaveText(/too many requests/i);
	await expect(letters).toHaveCount(5);

	await page.unroute('**/wordle?/enter');
	await expect(async () => {
		await page.keyboard.press('Enter');
		await expect(letters).toHaveCount(10, { timeout: 1000 });
	}).toPass();
	await expect(page.getByRole('alert')).toBeHidden();
});

test.describe('Controls of the prerendered pages', () => {
	const pages = ['/', '/about', ...routes.filter((route) => route.endsWith('/how-to-play'))];
	for (const path of pages) {
		test(`the theme, menu, language, and consent controls work on ${path}`, async ({ page }) => {
			// A script that the Content Security Policy blocks also causes an error here.
			const errors: string[] = [];
			page.on('pageerror', ({ message }) => errors.push(message));
			page.on('console', (message) => {
				if (message.type() === 'error') errors.push(message.text());
			});
			await page.setViewportSize({ width: 500, height: 900 });
			const response = await page.goto(path);
			// The file comes from the build, and not from SvelteKit.
			expect(await response!.text()).toContain('http-equiv="content-security-policy"');
			await openPage(page, path);

			const banner = page.getByRole('dialog', { name: /your data/i });
			await actAndWaitForPost(page, '/api/consent', 'analytics', () =>
				banner.getByRole('button', { name: 'Essential only' }).click()
			);
			await expect(banner).toBeHidden();

			await actAndWaitForPost(page, '/api/preferences', 'darkMode', () =>
				page.getByRole('button', { name: 'Toggle dark mode' }).click()
			);
			await expect(page.locator('html')).toHaveClass(/\bdark\b/);

			const menu = page.getByRole('button', { name: 'Toggle menu' });
			await menu.click();
			await expect(menu).toHaveAttribute('aria-expanded', 'true');
			await page.keyboard.press('Escape');
			await expect(menu).toHaveAttribute('aria-expanded', 'false');

			await page.getByRole('button', { name: /select language/i }).click();
			await actAndWaitForPost(page, '/api/preferences', 'locale', () =>
				page.getByRole('menuitemradio', { name: 'Nederlands' }).click()
			);
			await expect(page.getByRole('button', { name: 'Toggle dark mode' })).toBeHidden();
			expect(errors).toEqual([]);
		});
	}
});
