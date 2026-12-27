import { test, expect, type Page } from '@playwright/test';
import solve from '../src/lib/solver';
import { getSolverWords } from '../src/lib/words.server';
import { generatePuzzle } from '../src/routes/queens/game';
import { openPage, reloadPage } from './helpers';

/** Remove the consent banner, because it covers the controls at the bottom. */
async function dismissConsent(page: Page) {
	const banner = page.locator('.consent-banner');
	await banner.getByRole('button', { name: /essential/i }).click();
	await expect(banner).toBeHidden();
}

test.describe('Spelwijze', () => {
	test('shows the loading state until the saved game arrives', async ({ page }) => {
		let releaseGame = () => {};
		const gameReleased = new Promise<void>((resolve) => (releaseGame = resolve));
		await page.route('**/api/games/spelwijze*', async (route) => {
			await gameReleased;
			await route.continue();
		});
		await openPage(page, '/spelwijze');
		const loading = page.getByRole('status');
		await expect(loading).toContainText('Loading');

		releaseGame();
		await expect(loading).toBeHidden();
		await expect(page.locator('.welcome-screen')).toBeVisible();
	});

	test('starts a game and accepts correct words', async ({ page }) => {
		await openPage(page, '/spelwijze');
		await dismissConsent(page);
		const tiles = page.locator('.letter-tile');
		await expect(tiles.first()).toBeVisible();
		const letters = (await tiles.allInnerTexts()).map((letter) => letter.toLowerCase());
		const [first, second] = new Set(solve(getSolverWords(), letters, false));

		await page.getByRole('button', { name: /start the new game/i }).click();
		const input = page.getByRole('textbox');
		const add = page.getByRole('button', { name: /add/i });
		const found = page.locator('.found-word');
		await expect(input).toBeVisible();
		await expect(page.getByText(/-\d/)).toHaveCount(0);
		await expect(add).toBeDisabled();

		await input.fill(first);
		await add.click();
		await expect(found).toHaveText([first]);
		await expect(input).toHaveValue('');

		await input.fill(second);
		await input.press('Enter');
		await expect(found).toHaveCount(2);

		await input.fill('0000');
		await input.press('Enter');
		await expect(input).toHaveValue('');
		await expect(found).toHaveCount(2);
	});

	test('keeps the focus in the dialog at the end of the game', async ({ page }) => {
		const chars = ['a', 'r', 's', 't', 'e', 'n'];
		const foundWords = [...new Set(solve(getSolverWords(), chars, false))];
		await page.route('**/api/games/spelwijze*', (route) =>
			route.fulfill({
				json: {
					state: { gameId: '1', chars, foundWords, gameStarted: true, gameComplete: true }
				}
			})
		);
		await openPage(page, '/spelwijze');
		const dialog = page.getByRole('dialog', { name: /congratulations/i });
		const playAgain = dialog.getByRole('button');

		await expect(dialog).toBeFocused();
		for (const key of ['Shift+Tab', 'Tab', 'Shift+Tab']) {
			await page.keyboard.press(key);
			await expect(playAgain).toBeFocused();
		}
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(page.locator('.welcome-screen')).toBeVisible();
	});
});

test('Queens starts a game, and accepts and undoes a move', async ({ page }) => {
	await openPage(page, '/queens');
	await dismissConsent(page);
	const cell = page.getByRole('gridcell').first();
	await cell.press('Enter');
	await expect(cell).toHaveText('✕');
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(cell).toHaveText('');
});

test('Queens accepts mouse clicks, and keeps the result of a solved board', async ({ page }) => {
	const { board, solution } = generatePuzzle(6);
	const game = {
		size: 6,
		regions: board.map((row) => row.map((cell) => cell.region)),
		cells: Array(6).fill('000000'),
		moves: 0
	};
	await openPage(page, '/');
	// The server stores a new board without marks only for a visitor that it knows.
	await page.request.post('/api/preferences', { data: { soundEnabled: false } });
	const response = await page.request.post('/api/games/queens', { data: { type: 'new', game } });
	expect(response.ok()).toBe(true);
	await openPage(page, '/queens');
	await dismissConsent(page);
	const cells = page.getByRole('gridcell');
	await expect(cells).toHaveCount(36);

	const completed = page.waitForResponse(
		(r) => r.request().method() === 'POST' && r.request().postDataJSON().type === 'complete'
	);
	for (const { row, col } of solution) {
		const cell = cells.nth(row * 6 + col);
		await cell.click();
		await expect(cell).toHaveText('✕');
		await cell.click();
		await expect(cell).toContainText('♛');
	}
	expect((await completed).ok()).toBe(true);
	const wins = page.locator('.stat-value').first();
	const newGame = page.getByRole('button', { name: /new game/i });
	await expect(newGame).toBeVisible();
	await expect(wins).toHaveText('1');

	await reloadPage(page);
	await expect(newGame).toBeVisible();
	await expect(wins).toHaveText('1');
});

for (const path of ['/wordle', '/wordle-impossible']) {
	test(`${path} starts a new game when the word length changes`, async ({ page }) => {
		await openPage(page, path);
		await dismissConsent(page);
		const lengths = page.getByRole('group', { name: 'Word length' });
		const cells = page.locator('.grid .row').first().locator('.letter');
		await expect(cells).toHaveCount(5);

		await lengths.getByRole('button', { name: '6', exact: true }).click();
		await expect(cells).toHaveCount(6);
		await expect(lengths.getByRole('button', { pressed: true })).toHaveText('6');

		await reloadPage(page);
		await expect(cells).toHaveCount(6);
	});
}

test('The Wordle solver uses the word length and the entered letters', async ({ page }) => {
	await openPage(page, '/wordle-solver');
	await dismissConsent(page);
	const lengths = page.getByRole('group', { name: 'Word length' });
	const words = page.locator('.word-card');

	await lengths.getByRole('button', { name: /^4/ }).focus();
	await page.keyboard.press('Enter');
	await expect(lengths.getByRole('button', { pressed: true })).toHaveText(/^\s*4/);
	await expect(page.locator('.exact-positions input')).toHaveCount(4);
	await expect(words.first()).toHaveText(/^.{4}$/);

	await page.locator('.exact-positions input').first().fill('b');
	const absent = page.getByRole('textbox', { name: /absent letters/i });
	await absent.fill('aeio');
	await expect.poll(async () => (await words.allInnerTexts()).join(' ')).toMatch(/^[^aeio]+$/);
	for (const word of await words.allInnerTexts()) expect(word).toMatch(/^b.{3}$/);

	await page.getByRole('button', { name: 'Reset' }).click();
	await expect(absent).toHaveValue('');
	await expect(page.locator('.exact-positions input').first()).toHaveValue('');
});
