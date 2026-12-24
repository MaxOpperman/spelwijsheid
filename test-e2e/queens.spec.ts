import { expect, test } from '@playwright/test';
import { generatePuzzle, QueensGame } from '../src/routes/queens/game';
import { openPage, reloadPage } from './helpers';

test('Queens keeps the regions of a large board, and changes a cell one step per click', async ({
	page
}) => {
	const { board, solution } = generatePuzzle(12);
	const saved = new QueensGame({ size: 12, board, solution }).serialize();
	await openPage(page, '/');
	const response = await page.request.post('/api/games/queens', {
		data: { type: 'new', game: saved }
	});
	expect(response.ok()).toBe(true);

	await openPage(page, '/queens');
	await page
		.locator('.consent-banner')
		.getByRole('button', { name: /essential/i })
		.click();
	const cells = page.getByRole('gridcell');
	await expect(cells).toHaveCount(144);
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
			r.request().postData()!.includes('|q')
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
