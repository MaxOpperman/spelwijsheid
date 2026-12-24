import { test, expect, type Locator, type Page } from '@playwright/test';

const ROUTES = [
	'/',
	'/about',
	'/about/you',
	'/wordle',
	'/wordle/how-to-play',
	'/wordle-impossible',
	'/wordle-impossible/how-to-play',
	'/wordle-solver',
	'/spelwijze',
	'/spelwijze/how-to-play',
	'/spelwijze-solver',
	'/spelwijze-solver/how-to-play',
	'/queens',
	'/queens/how-to-play',
	'/pinpoint',
	'/pinpoint/how-to-play'
];

/** The banner shows only after hydration. When it is gone, all event handlers are active. */
async function dismissConsent(page: Page) {
	const banner = page.locator('.consent-banner');
	await banner.getByRole('button', { name: /essential/i }).click();
	await expect(banner).toBeHidden();
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
	const html = page.locator('html');
	const isDark = await html.evaluate((el) => el.classList.contains('dark'));
	if (isDark !== (theme === 'dark')) {
		await page.getByRole('button', { name: 'Toggle dark mode' }).click();
	}
	await expect(html).toHaveClass(theme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/);
}

/** Focuses the element with the keyboard, so that `:focus-visible` applies. */
async function focusWithKeyboard(page: Page, target: Locator) {
	await target.focus();
	await page.keyboard.press('Shift+Tab');
	await page.keyboard.press('Tab');
	await expect(target).toBeFocused();
}

async function expectFocusOutline(page: Page, target: Locator) {
	const focusColor = await page.evaluate(() => {
		const probe = document.createElement('span');
		probe.style.color = 'var(--color-focus)';
		document.body.append(probe);
		const { color } = getComputedStyle(probe);
		probe.remove();
		return color;
	});

	await focusWithKeyboard(page, target);
	await expect(target).toHaveCSS('outline-style', 'solid');
	await expect(target).toHaveCSS('outline-width', '3px');
	await expect(target).toHaveCSS('outline-color', focusColor);
}

/** Supplies a started game, because the server needs an AI service to make one. */
async function openStartedPinpointGame(page: Page) {
	const game = {
		started: true,
		generating: false,
		generationFailed: false,
		clues: ['one', 'two', 'three', 'four', 'five'],
		revealed: 2,
		solved: false,
		failed: false,
		previousGuesses: ['wrong'],
		word: null
	};
	// SvelteKit reads page data in the flat format of `devalue`.
	const data: unknown[] = [];
	const flatten = (value: unknown): number => {
		const index = data.push(value) - 1;
		if (Array.isArray(value)) {
			data[index] = value.map(flatten);
		} else if (value !== null && typeof value === 'object') {
			data[index] = Object.fromEntries(
				Object.entries(value).map(([key, entry]) => [key, flatten(entry)])
			);
		}
		return index;
	};
	flatten(game);

	await page.route('**/pinpoint/__data.json*', (route) =>
		route.fulfill({
			json: { type: 'data', nodes: [null, { type: 'data', data, uses: {} }] }
		})
	);
	await page.getByRole('button', { name: /games/i }).click();
	await page.getByRole('link', { name: 'Pinpoint', exact: true }).click();
	await expect(page.locator('input[name="guess"]')).toBeVisible();
}

for (const theme of ['light', 'dark'] as const) {
	test.describe(`Focus indicators in the ${theme} theme`, () => {
		async function open(page: Page, path: string) {
			await page.goto(path);
			await dismissConsent(page);
			await setTheme(page, theme);
		}

		test('are visible on the shared controls', async ({ page }) => {
			await page.goto('/');
			await setTheme(page, theme);
			const banner = page.locator('.consent-banner');
			await expect(banner).toBeVisible();
			await expectFocusOutline(page, banner.getByRole('button', { name: 'Accept all' }));
			await expectFocusOutline(page, page.getByRole('button', { name: /games/i }));
			await expectFocusOutline(page, page.getByRole('button', { name: /select language/i }));
		});

		for (const path of ['/wordle', '/wordle-impossible']) {
			test(`are visible on ${path}`, async ({ page }) => {
				await open(page, path);
				await expectFocusOutline(page, page.locator('button[data-key="q"]'));

				for (const letter of 'crane') {
					await page.locator(`button[data-key="${letter}"]`).click();
				}
				const enter = page.locator('button[data-key="enter"]');
				await expect(enter).toBeEnabled();
				await expectFocusOutline(page, enter);
			});
		}

		test('are visible on /spelwijze-solver', async ({ page }) => {
			await open(page, '/spelwijze-solver');
			await expectFocusOutline(page, page.locator('.input-grid input').nth(1));
			await expectFocusOutline(page, page.locator('.toggle-buttons button').first());
		});

		test('are visible on /pinpoint', async ({ page }) => {
			await open(page, '/');
			await openStartedPinpointGame(page);
			await expectFocusOutline(page, page.locator('input[name="guess"]'));
		});
	});
}

test.describe('Narrow viewport', () => {
	test.use({ viewport: { width: 320, height: 700 } });

	for (const path of ROUTES) {
		test(`${path} does not overflow horizontally`, async ({ page }) => {
			await page.goto(path);
			const banner = page.locator('.consent-banner');
			for (const name of ['Essential only', 'Accept all']) {
				await expect(banner.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
			}
			await dismissConsent(page);

			await expect
				.poll(() => page.evaluate(() => document.documentElement.scrollWidth))
				.toBeLessThanOrEqual(320);
		});
	}

	test('the mobile menu opens, closes, and leaves the focus order', async ({ page }) => {
		await page.goto('/');
		await dismissConsent(page);
		const toggle = page.getByRole('button', { name: 'Toggle menu' });
		const about = page.locator('nav a[href="/about"]');

		await expect(about).toBeHidden();
		await toggle.click();
		await expect(about).toBeInViewport();
		await toggle.click();
		await expect(about).toBeHidden();
	});
});

test('Shared controls do not animate when the user prefers reduced motion', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/');

	const button = page.locator('.consent-banner').getByRole('button', { name: 'Accept all' });
	const duration = await button.evaluate((el) =>
		parseFloat(getComputedStyle(el).transitionDuration)
	);
	expect(duration).toBeLessThan(0.001);
});
