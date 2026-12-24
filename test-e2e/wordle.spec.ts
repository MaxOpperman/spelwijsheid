import { test, expect, type Page } from '@playwright/test';
import { getWordleWords } from '../src/lib/words.server';
import { openPage, reloadPage } from './helpers';
import { ImpossibleGame } from '../src/routes/wordle-impossible/game';

const WORDS = ['crane', 'slate', 'pound', 'light', 'broom', 'fudge'];

const playAgain = (page: Page) => page.locator('button.restart');

/** The letters that the form sends as the guess */
const typedLetters = (page: Page) =>
	page
		.locator('input[name="guess"]:enabled')
		.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value).join(''));

/** Enter a word and wait for the server to answer. */
async function enterWord(page: Page, word: string) {
	await page.keyboard.type(word);
	const response = page.waitForResponse((r) => r.url().includes('?/enter'));
	await page.keyboard.press('Enter');
	return (await response).json();
}

/** Guess until the game ends. A random answer can end the game before the last word. */
async function playGame(page: Page) {
	for (const [index, word] of WORDS.entries()) {
		await enterWord(page, word);
		await expect(page.locator('.letter.exact, .letter.close, .letter.missing')).toHaveCount(
			(index + 1) * word.length
		);
		if (await playAgain(page).isVisible()) return;
	}
}

/** Guess words that agree with all the previous answers until the player wins. */
async function winImpossibleGame(page: Page) {
	const words = getWordleWords({ splitIjDigraph: true });
	const guesses: string[] = [];
	const answers: string[] = [];
	while (!(await playAgain(page).isVisible())) {
		const saved = { id: '', startTime: 0, endTime: null, guesses, answers };
		guesses.push(new ImpossibleGame(saved, words).possibleWords[0]);
		await enterWord(page, guesses.at(-1)!);
		await expect(page.locator('.counter-value')).toHaveText(String(guesses.length));
		// The board shows the last six rows. A row for the next guess can follow the last answer.
		const letters = page.locator('.letter.exact, .letter.close, .letter.missing');
		const classes = await letters.evaluateAll((all) => all.slice(-5).map((l) => l.className));
		answers.push(
			classes.map((c) => (c.includes('exact') ? 'x' : c.includes('close') ? 'c' : '_')).join('')
		);
	}
}

test.describe('Wordle', () => {
	test('keeps the statistics after a game and a reload', async ({ page }) => {
		await openPage(page, '/wordle');

		for (const gamesPlayed of ['1', '2', '3']) {
			await playGame(page);
			await expect(page.locator('.stat-value').first()).toHaveText(gamesPlayed);
			await reloadPage(page);
			await expect(page.locator('.stat-value').first()).toHaveText(gamesPlayed);
			await playAgain(page).click();
			await expect(playAgain(page)).toBeHidden();
		}
	});

	test('shows the end of the game in a second tab that is not up to date', async ({
		page,
		context
	}) => {
		await openPage(page, '/wordle');
		const staleTab = await context.newPage();
		await openPage(staleTab, '/wordle');
		await playGame(page);

		const response = await enterWord(staleTab, 'crane');

		expect(response).toMatchObject({ type: 'failure', status: 400 });
		await expect(playAgain(staleTab)).toBeVisible();
	});
});

test.describe('Impossible Wordle', () => {
	test('keeps the statistics, and shows the end of the game in a second tab', async ({
		page,
		context
	}) => {
		await openPage(page, '/wordle-impossible');
		const staleTab = await context.newPage();
		await openPage(staleTab, '/wordle-impossible');
		await winImpossibleGame(page);

		const response = await enterWord(staleTab, 'crane');

		expect(response).toMatchObject({ type: 'failure', status: 400 });
		await expect(playAgain(staleTab)).toBeVisible();
		await reloadPage(page);
		await expect(page.locator('.stat-value').first()).toHaveText('1');
	});
});

for (const path of ['/wordle', '/wordle-impossible']) {
	test(`${path} keeps the letters of a bad guess, and removes them after a good guess`, async ({
		page
	}) => {
		await openPage(page, path);
		const enter = page.locator('button[data-key="enter"]');

		expect(await enterWord(page, 'zzzzz')).toMatchObject({ type: 'failure', status: 400 });
		await expect(page.locator('.grid')).toHaveClass(/bad-guess/);
		await expect(page.locator('.row.current')).toHaveCSS('animation-name', /wiggle/);
		expect(await typedLetters(page)).toBe('zzzzz');
		await expect(enter).toBeEnabled();

		for (let i = 0; i < 5; i += 1) await page.keyboard.press('Backspace');
		await enterWord(page, 'crane');
		await expect(page.locator('.letter.exact, .letter.close, .letter.missing')).toHaveCount(5);
		if (await playAgain(page).isVisible()) return;
		await expect.poll(() => typedLetters(page)).toBe('');
		await expect(page.locator('.grid')).not.toHaveClass(/bad-guess/);
	});
}
