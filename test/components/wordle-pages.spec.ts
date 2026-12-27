import { cleanup, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { darkMode } from '$lib/stores/darkMode';
import { Locale, locale } from '$lib/stores/locale';
import ImpossiblePage from '../../src/routes/wordle-impossible/+page.svelte';
import WordlePage from '../../src/routes/wordle/+page.svelte';

type WordleData = ComponentProps<typeof WordlePage>['data'];
type ImpossibleData = ComponentProps<typeof ImpossiblePage>['data'];

const WORDLE: WordleData = {
	wordLength: 5,
	guesses: ['crane', 'apple', '', '', '', ''],
	answers: ['_c__x', 'c___x'],
	answer: null,
	answerUsesDigraph: false,
	stats: {
		gamesPlayed: 4,
		gamesWon: 3,
		currentStreak: 2,
		maxStreak: 2,
		guessDistribution: { 1: 0, 2: 1, 3: 2, 4: 0, 5: 0, 6: 0 }
	}
};
const IMPOSSIBLE: ImpossibleData = {
	wordLength: 5,
	guesses: ['crane', 'apple'],
	answers: ['_c__x', 'c___x'],
	answer: null,
	startTime: 1_790_000_000_000,
	endTime: null,
	stats: {
		gamesPlayed: 1,
		totalCorrectGuesses: 1,
		bestTime: 1000,
		totalTime: 1000,
		guessDistribution: { 3: 1 }
	}
};

beforeEach(() => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('{}'))
	);
	// jsdom has no media queries. Reduced motion prevents the confetti.
	vi.stubGlobal('matchMedia', () => ({
		matches: true,
		addEventListener: () => {},
		removeEventListener: () => {}
	}));
	locale.set(Locale.EN_US);
	darkMode.set(false);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function openWordle(data: Partial<WordleData> = {}, form: { badGuess?: boolean } | null = null) {
	return render(WordlePage, { data: { ...WORDLE, ...data }, form });
}

function openImpossible(
	data: Partial<ImpossibleData> = {},
	form: { badGuess?: boolean } | null = null
) {
	return render(ImpossiblePage, { data: { ...IMPOSSIBLE, ...data }, form });
}

/** The two games show the same grid and keyboard, but each game has its own data. */
const GAMES = [
	// Wordle always has six guesses. The empty guesses are for the next rows.
	{
		name: 'Wordle',
		open: openWordle,
		toGuesses: (words: string[]) => [...words, ...Array(6).fill('')].slice(0, 6)
	},
	{ name: 'Impossible Wordle', open: openImpossible, toGuesses: (words: string[]) => words }
];

const key = (name: string) => document.querySelector<HTMLButtonElement>(`[data-key="${name}"]`)!;
const rows = () => [...document.querySelectorAll('.grid .row')];
const letters = (row: Element) => [...row.querySelectorAll('.letter')];
/** The text that a screen reader reads for each letter of a row */
const rowText = (row: Element) =>
	letters(row).map((letter) => letter.textContent?.replace(/\s+/g, ' ').trim());
const rowWord = (row: Element) =>
	letters(row)
		.map((letter) => letter.firstChild?.textContent?.trim())
		.join('');
const currentRow = () => document.querySelector('.grid .row.current')!;
/** The guess that the form sends */
const formGuess = () => new FormData(document.querySelector('form')!).getAll('guess').join('');

describe.each(GAMES)('$name grid', ({ open, toGuesses }) => {
	it('shows each answer with a class and with text for a screen reader', () => {
		open();
		expect(rows()).toHaveLength(6);
		expect(screen.getAllByRole('heading', { name: /^Row \d$/ })).toHaveLength(6);
		expect(rowText(rows()[0])).toEqual([
			'c (absent)',
			'r (present)',
			'a (absent)',
			'n (absent)',
			'e (correct)'
		]);
		const [c, r, , , e] = letters(rows()[0]).map(({ classList }) => classList);
		expect(c.contains('missing')).toBe(true);
		expect(r.contains('close')).toBe(true);
		expect(e.contains('exact')).toBe(true);
		expect(rowText(rows()[5])).toEqual(Array(5).fill('empty'));
	});

	it.each([
		[Locale.EN_US, 'Row 1', ['absent', 'present', 'correct'], 'empty', 'How to play'],
		[Locale.EN_GB, 'Row 1', ['absent', 'present', 'correct'], 'empty', 'How to play'],
		[Locale.NL_NL, 'Rij 1', ['afwezig', 'aanwezig', 'correct'], 'leeg', 'Hoe te spelen']
	])('uses the texts of %s', (language, row, [absent, present, correct], empty, howToPlay) => {
		locale.set(language);
		open();
		expect(screen.getByRole('heading', { name: row })).toBeDefined();
		expect(rowText(rows()[0])).toEqual([
			`c (${absent})`,
			`r (${present})`,
			`a (${absent})`,
			`n (${absent})`,
			`e (${correct})`
		]);
		expect(rowText(rows()[5])).toEqual(Array(5).fill(empty));
		for (const name of [`c ${absent}`, `r ${present}`, `e ${correct}`]) {
			expect(screen.getByRole('button', { name })).toBeDefined();
		}
		expect(screen.getByRole('link', { name: howToPlay })).toBeDefined();
	});

	it('shows the typed letters in the current row, and selects the next letter', async () => {
		const user = userEvent.setup();
		open();
		expect(currentRow()).toBe(rows()[2]);
		await user.keyboard('ab');

		expect(rowText(currentRow())).toEqual(['a empty', 'b empty', 'empty', 'empty', 'empty']);
		expect(letters(currentRow()).map((l) => l.classList.contains('selected'))).toEqual([
			false,
			false,
			true,
			false,
			false
		]);
		expect(document.querySelectorAll('.letter.selected')).toHaveLength(1);
		expect(formGuess()).toBe('ab');
	});

	it('uses the word length', () => {
		open({ wordLength: 4, guesses: toGuesses([]), answers: [] });
		expect(rows().map((row) => letters(row).length)).toEqual(Array(6).fill(4));
		expect(screen.getByRole('button', { name: '4', pressed: true })).toBeDefined();
	});

	it('shows a bad guess', () => {
		const grid = () => document.querySelector('.grid')!.classList;
		const { unmount } = open();
		expect(grid().contains('bad-guess')).toBe(false);
		unmount();
		open({}, { badGuess: true });
		expect(grid().contains('bad-guess')).toBe(true);
	});
});

describe.each(GAMES)('$name keyboard', ({ open, toGuesses }) => {
	it('shows the best known answer of each letter', () => {
		open();
		const states = Object.fromEntries(
			['e', 'r', 'a', 'c', 'q'].map((letter) => [
				letter,
				[key(letter).getAttribute('aria-label')?.trim(), key(letter).className.split(' ')[0]]
			])
		);
		expect(states.e).toEqual(['e correct', 'exact']);
		expect(states.r).toEqual(['r present', 'close']);
		expect(states.c).toEqual(['c absent', 'missing']);
		// A letter keeps its first answer, unless a later answer is correct.
		expect(states.a).toEqual(['a absent', 'missing']);
		expect(states.q[0]).toBe('q');
		expect(document.querySelectorAll('.keyboard .row button')).toHaveLength(26);
	});

	it('changes the state of a letter when a later answer is correct', () => {
		open({ guesses: toGuesses(['crane', 'rinse']), answers: ['_c__x', 'x___x'] });
		expect(key('r').getAttribute('aria-label')).toBe('r correct');
		expect(key('r').classList.contains('exact')).toBe(true);
	});

	it('accepts mouse clicks and keys, and can submit only a full word', async () => {
		const user = userEvent.setup();
		open();
		const submit = vi.fn((event: Event) => {
			event.preventDefault();
			event.stopImmediatePropagation();
		});
		window.addEventListener('submit', submit, { capture: true });

		await user.keyboard('wHOL');
		expect(key('enter').disabled).toBe(true);
		await user.keyboard('{Enter}');
		expect(submit).not.toHaveBeenCalled();

		await user.keyboard('e');
		expect(formGuess()).toBe('whole');
		expect(key('enter').disabled).toBe(false);
		expect(key('enter').classList.contains('selected')).toBe(true);
		expect(key('a').disabled).toBe(true);
		await user.keyboard('x');
		expect(formGuess()).toBe('whole');
		await user.keyboard('{Enter}');
		expect(submit).toHaveBeenCalledTimes(1);

		await user.keyboard('{Backspace}');
		await user.click(key('backspace'));
		await user.click(key('q'));
		expect(formGuess()).toBe('whoq');
		window.removeEventListener('submit', submit, { capture: true });
	});

	it.each(['"', '\\', ']', '"], [data-key="q'])('ignores the key %j', async (name) => {
		const errors = vi.fn((event: ErrorEvent) => event.preventDefault());
		window.addEventListener('error', errors);
		open();
		window.dispatchEvent(new KeyboardEvent('keydown', { key: name }));
		window.removeEventListener('error', errors);
		expect(errors).not.toHaveBeenCalled();
		await tick();
		expect(formGuess()).toBe('');
	});

	it('ignores a key together with the Meta key, and other keys', async () => {
		const user = userEvent.setup();
		open();
		await user.keyboard('{Meta>}a{/Meta}1{Shift}');
		expect(formGuess()).toBe('');
	});
});

describe('Wordle', () => {
	it('sends each key to the server when the browser has no JavaScript', () => {
		openWordle();
		for (const name of ['q', 'backspace']) {
			const { name: field, value } = key(name);
			expect([field, value]).toEqual(['key', name]);
			expect(key(name).getAttribute('formaction')).toBe('?/update');
		}
		expect(key('enter').hasAttribute('formaction')).toBe(false);
	});

	it('starts with the letters that the server saved', () => {
		openWordle({ guesses: ['crane', 'apple', 'wh', '', '', ''] });
		expect(rowWord(currentRow())).toBe('wh');
		expect(formGuess()).toBe('wh');
	});

	it('joins i and j when the answer contains the letter ĳ', async () => {
		const user = userEvent.setup();
		openWordle({ answerUsesDigraph: true });
		await user.keyboard('bij');
		expect(formGuess()).toBe('bĳ');
		await user.keyboard('{Backspace}');
		expect(formGuess()).toBe('bi');
		await user.keyboard('{Backspace}');
		expect(formGuess()).toBe('b');
	});

	it('does not join i and j for a different answer', async () => {
		const user = userEvent.setup();
		openWordle();
		await user.keyboard('bij');
		expect(formGuess()).toBe('bij');
	});

	it('shows the answer, the statistics, and a new game after a loss', () => {
		openWordle({
			guesses: Array(6).fill('crane'),
			answers: Array(6).fill('_c__x'),
			answer: 'whole'
		});
		expect(screen.getByText('the answer was "whole"')).toBeDefined();
		expect(screen.getByText('Statistics')).toBeDefined();
		const restart = screen.getByRole('button', { name: /game over :\( play again\?/ });
		expect(restart.getAttribute('formaction')).toBe('?/restart');
		expect(document.querySelector('.keyboard')).toBeNull();
		expect(document.querySelector('.row.current')).toBeNull();
	});

	it('shows a win without the answer, and ignores keys', async () => {
		const user = userEvent.setup();
		openWordle({ guesses: ['whole', '', '', '', '', ''], answers: ['xxxxx'] });
		expect(screen.getByRole('button', { name: /you won :\) play again\?/ })).toBeDefined();
		expect(screen.queryByText(/the answer was/)).toBeNull();
		await user.keyboard('a{Enter}');
		expect(rowWord(rows()[1])).toBe('');
		expect(document.querySelector('.row.current')).toBeNull();
	});
});

describe('Impossible Wordle', () => {
	it('does not send single keys to the server', () => {
		openImpossible();
		for (const name of ['q', 'backspace', 'enter']) {
			expect(key(name).hasAttribute('formaction')).toBe(false);
			expect(key(name).hasAttribute('name')).toBe(false);
		}
	});

	it('shows only the last rows of a long game, and all answers on the keyboard', async () => {
		const user = userEvent.setup();
		const guesses = ['quick', 'bbbbb', 'ccccc', 'ddddd', 'eeeee', 'fffff', 'ggggg'];
		openImpossible({ guesses, answers: guesses.map(() => '_____') });
		await user.keyboard('zz');
		expect(rows().map(rowWord)).toEqual([...guesses.slice(2), 'zz']);
		expect(key('q').getAttribute('aria-label')).toBe('q absent');
		expect(document.querySelector('.counter-value')?.textContent).toBe('7');
	});

	it('shows the answer, the time, and a new game after a win', () => {
		openImpossible({
			guesses: ['crane', 'whole'],
			answers: ['_c__x', 'xxxxx'],
			answer: 'whole',
			endTime: IMPOSSIBLE.startTime + 83_400
		});
		expect(screen.getByText('het antwoord was "whole"')).toBeDefined();
		const restart = screen.getByRole('button', { name: /je hebt gewonnen in 1m 23\.4s!/ });
		expect(restart.getAttribute('formaction')).toBe('?/restart');
		expect(document.querySelector('.keyboard')).toBeNull();
		expect(rows()).toHaveLength(6);
		expect(document.querySelector('.row.current')).toBeNull();
	});
});
