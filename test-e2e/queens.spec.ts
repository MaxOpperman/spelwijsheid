import { expect, test, type Page } from '@playwright/test';
import { generatePuzzle, QueensGame, type Cell } from '../src/routes/queens/game';
import { openPage, reloadPage } from './helpers';

/** Save a board as the active game, and open it. */
async function openBoard(page: Page, board: Cell[][]) {
	const game = new QueensGame({ size: board.length, board, solution: [] }).serialize();
	await openPage(page, '/');
	// The server stores a new board without marks only for a visitor that it knows.
	await page.request.post('/api/preferences', { data: { soundEnabled: false } });
	const response = await page.request.post('/api/games/queens', { data: { type: 'new', game } });
	expect(response.ok()).toBe(true);

	await openPage(page, '/queens');
	await page
		.locator('.consent-banner')
		.getByRole('button', { name: /essential/i })
		.click();
	const cells = page.getByRole('gridcell');
	await expect(cells).toHaveCount(board.length ** 2);
	return cells;
}

test('Queens keeps the regions of a large board, and changes a cell one step per click', async ({
	page
}) => {
	const { board, solution } = generatePuzzle(12);
	const cells = await openBoard(page, board);
	const getColors = () =>
		cells.evaluateAll((all) => all.map((cell) => getComputedStyle(cell).backgroundColor));
	const colors = await getColors();
	expect(new Set(colors).size).toBe(12);

	const first = cells.first();
	await first.click();
	await expect(first).toHaveText('✕');
	// The page saves the board after a short delay. Wait for the save that has the queen.
	const stored = page.waitForResponse(
		(r) =>
			r.request().method() === 'POST' &&
			r.request().postDataJSON().type === 'save' &&
			r.request().postDataJSON().game.cells[0][0] === 'q'
	);
	await first.click();
	await expect(first).toContainText('♛');
	await stored;

	await reloadPage(page);
	await expect(first).toContainText('♛');
	expect(await getColors()).toEqual(colors);

	for (const { row, col } of solution) {
		const cell = cells.nth(row * 12 + col);
		while (!(await cell.innerText()).includes('♛')) await cell.click();
	}
	if (!solution.some(({ row, col }) => row === 0 && col === 0)) await first.click();
	await expect(page.getByRole('button', { name: /new game/i })).toBeVisible();
});

test('Queens marks the queens that break a rule, and removes the marks', async ({ page }) => {
	const size = 6;
	// Each row is one region, but region 0 also has the last cell of the second row.
	const board = Array.from({ length: size }, (_, row) =>
		Array.from({ length: size }, (_, col): Cell => {
			const region = row === 1 && col === size - 1 ? 0 : row;
			return { row, col, state: 'empty', region };
		})
	);
	const cells = await openBoard(page, board);
	const queens = page.locator('.queen');
	const invalidQueens = page.locator('.queen.invalid');

	const first = cells.first();
	await first.click({ clickCount: 2 });
	await expect(queens).toHaveCount(1);
	await expect(invalidQueens).toHaveCount(0);

	for (const [reason, row, col, marks] of [
		['the same row', 0, 3, 2],
		['the same column', 3, 0, 2],
		['adjacent diagonally', 1, 1, 2],
		['the same region', 1, 5, 2],
		['no rule', 3, 3, 0]
	] as const) {
		const second = cells.nth(row * size + col);
		await second.click({ clickCount: 2 });
		await expect(queens, reason).toHaveCount(2);
		await expect(invalidQueens, reason).toHaveCount(marks);

		// The next click removes the second queen.
		await second.click();
		await expect(queens, reason).toHaveCount(1);
		await expect(invalidQueens, reason).toHaveCount(0);
	}
});
