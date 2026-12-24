import { test, expect, type Page } from '@playwright/test';
import { generatePuzzle } from '../src/routes/queens/game';
import { actAndWaitForPost, openPage, openStaticOrAppPage, routes } from './helpers';

// These tests run with the development server and with the production build.

/** Record each violation of the Content Security Policy in the page. */
async function recordViolations(page: Page): Promise<string[]> {
	const violations: string[] = [];
	await page.exposeFunction('reportViolation', (text: string) => violations.push(text));
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			const { effectiveDirective, blockedURI, sample } = event;
			(window as unknown as { reportViolation: (text: string) => void }).reportViolation(
				`${effectiveDirective} ${blockedURI} ${sample}`
			);
		});
	});
	// The browser also reports a violation that occurs before the listener exists.
	page.on('console', (message) => {
		if (/content security policy/i.test(message.text())) violations.push(message.text());
	});
	return violations;
}

test.describe('Content Security Policy', () => {
	for (const colorScheme of ['light', 'dark'] as const) {
		test.describe(`with the ${colorScheme} theme`, () => {
			test.use({ colorScheme });

			for (const route of routes) {
				test(`has no violation on ${route}`, async ({ page }) => {
					const violations = await recordViolations(page);
					const isInteractive = await openStaticOrAppPage(page, route);
					if (isInteractive) await expect(page.getByRole('dialog')).toBeVisible();
					await expect(page.locator('html')).toHaveClass(
						colorScheme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/
					);
					await page.evaluate(() => document.fonts.ready.then(() => undefined));
					expect(violations).toEqual([]);
				});
			}
		});
	}

	test('blocks an inline script', async ({ page }) => {
		const violations = await recordViolations(page);
		for (const route of ['/wordle', '/queens/how-to-play']) {
			violations.length = 0;
			await openStaticOrAppPage(page, route);
			await page.evaluate(() => {
				const script = document.createElement('script');
				script.textContent = 'window.wasInjected = true';
				document.body.append(script);
			});
			expect(await page.evaluate(() => 'wasInjected' in window)).toBe(false);
			await expect.poll(() => violations.join()).toContain('script-src');
		}
	});

	test('permits the confetti after a win', async ({ page }) => {
		const { board, solution } = generatePuzzle(6);
		for (const { row, col } of solution) board[row][col].state = 'queen';
		const cells = board.map((row) => row.map((c) => (c.state === 'queen' ? 'q' : '0')).join(''));
		const regions = board.map((row) => row.map((c) => c.region));
		const game = { size: 6, regions, cells, moves: 12 };
		const violations = await recordViolations(page);
		await page.route('**/api/games/queens', (route) =>
			route.fulfill({ json: { game, pausedTime: 0, completionTime: 5, sizes: [] } })
		);
		await openPage(page, '/queens');
		const style = page.locator('style[data-neoconfetti]');
		await expect(style).toHaveCount(1);
		expect(await style.evaluate((el: HTMLStyleElement) => el.sheet!.cssRules.length)).not.toBe(0);
		expect(violations).toEqual([]);
	});
});

test('applies the saved theme before the first paint', async ({ page }) => {
	await openPage(page, '/');
	await actAndWaitForPost(page, '/api/preferences', 'darkMode', () =>
		page.getByRole('button', { name: 'Toggle dark mode' }).click()
	);
	// Without the modules, only the inline script can apply the theme.
	await page.route('**/*.js', (route) => route.abort());
	for (const route of ['/', '/wordle']) {
		await page.goto(route);
		await expect(page.locator('html')).toHaveClass(/\bdark\b/);
	}
});
