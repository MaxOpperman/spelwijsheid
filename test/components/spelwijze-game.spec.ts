import { cleanup, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GameState from '../../src/routes/spelwijze/GameState.svelte';

const NOW = 1_790_000_000_000;
/** The letters give the words "aren", "nest", "rest", "star", and "taster" (5 in total). */
const WORDS = ['aren', 'nest', 'rest', 'star', 'taster', 'boom'];
const SAVED = {
	gameId: '1',
	chars: ['a', 'e', 'n', 'r', 't', 's', '', '', '', ''],
	foundWords: [] as string[],
	gameStarted: true,
	gameComplete: false,
	gamePaused: false,
	score: 0,
	timeStarted: (NOW - 60_000) as number | null,
	pausedTime: 0,
	pauseStartTime: null as number | null,
	elapsedTime: 60
};

let saves: (typeof SAVED)[];

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	saves = [];
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const wait = async (seconds: number) => {
	await vi.advanceTimersByTimeAsync(seconds * 1000);
	await tick();
};

/** Open the game. The server returns `response` for a read, and stores each save in `saves`. */
async function open(response: () => Response | Promise<Response>, locale?: string) {
	const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
		if (init?.method !== 'POST') return response();
		saves.push(JSON.parse(String(init.body)));
		return new Response('{}');
	});
	vi.stubGlobal('fetch', fetch);
	const view = render(GameState, { wordList: WORDS, locale });
	await wait(0);
	return { ...view, fetch };
}

const openSaved = (state: Partial<typeof SAVED> = {}) =>
	open(() => Response.json({ state: { ...SAVED, ...state } }));

const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const input = () => screen.getByRole<HTMLInputElement>('textbox');
const found = () => [...document.querySelectorAll('.found-word')].map((w) => w.textContent?.trim());

describe('Spelwijze words', () => {
	it('accepts a correct word one time, with the button and with Enter', async () => {
		const user = setup();
		const total = await countWords();
		await openSaved();
		await user.type(input(), ' STAR ');
		await user.click(screen.getByRole('button', { name: /add/i }));
		expect(found()).toEqual(['star']);
		expect(input().value).toBe('');

		await user.type(input(), 'star{Enter}');
		expect(found()).toEqual(['star']);
		expect(screen.getByText(`1/${total}`)).toBeDefined();
		expect(screen.getByText(`${Math.round(100 / total)}%`)).toBeDefined();
	});

	it('rejects a wrong word, and ignores an empty word', async () => {
		const user = setup();
		await openSaved();
		await user.type(input(), 'boom{Enter}');
		expect(found()).toEqual([]);
		expect(input().value).toBe('');
		await user.type(input(), '  {Enter}');
		expect(found()).toEqual([]);
		expect(input().value).toBe('  ');
	});
});

/** The number of words in WORDS that the saved letters permit */
async function countWords() {
	const { unmount } = await openSaved({ gameStarted: false });
	const total = Number(document.querySelector('.stat-number')?.textContent);
	unmount();
	expect(total).toBeGreaterThan(1);
	return total;
}

/** Find words until the game is complete. */
async function findAllWords(user: ReturnType<typeof setup>) {
	for (const word of WORDS) {
		if (screen.queryByRole('dialog')) return;
		await user.type(input(), `${word}{Enter}`);
	}
}

describe('Spelwijze completion', () => {
	it('stops the timer and gives a score when the player finds the last word', async () => {
		const user = setup();
		const total = await countWords();
		saves = [];
		await openSaved();
		await findAllWords(user);

		const dialog = screen.getByRole('dialog', { name: /congratulations/i });
		// 10 for each word, 300 less the 60 seconds, and 100 for a complete game.
		const score = total * 10 + 240 + 100;
		expect(dialog.textContent).toContain(String(score));
		expect(dialog.textContent).toContain('1:00');
		await wait(5);
		expect(dialog.textContent).toContain('1:00');
		expect(saves.at(-1)).toMatchObject({ gameComplete: true, score, elapsedTime: 60 });

		await user.click(screen.getByRole('button', { name: /play again/i }));
		expect(screen.queryByRole('dialog')).toBeNull();
		await wait(1);
		expect(saves.at(-1)).toMatchObject({
			gameStarted: false,
			gameComplete: false,
			foundWords: [],
			score: 0,
			timeStarted: null
		});
	});

	it('completes a saved game that has all the words', async () => {
		const user = setup();
		await openSaved();
		await findAllWords(user);
		const foundWords = found() as string[];
		cleanup();
		await openSaved({ foundWords });
		expect(screen.getByRole('dialog').textContent).toContain('1:00');
	});
});

describe('Spelwijze storage', () => {
	it('sends one save for changes in the same second, to the URL of the locale', async () => {
		const user = setup();
		const { fetch } = await open(() => Response.json({ state: SAVED }), 'nl-NL');
		await user.type(input(), 'star{Enter}rest{Enter}');
		expect(saves).toEqual([]);
		await wait(1);
		expect(saves).toHaveLength(1);
		expect(saves[0]).toMatchObject({ gameId: '1', chars: SAVED.chars, foundWords: found() });
		expect(new Set(fetch.mock.calls.map(([url]) => url))).toEqual(
			new Set(['/api/games/spelwijze?locale=nl-NL'])
		);
		await wait(10);
		expect(saves).toHaveLength(1);
	});

	it('saves the last word when the player leaves the page immediately', async () => {
		const user = setup();
		const { unmount } = await openSaved();
		await wait(2);
		saves = [];
		await user.type(input(), 'star{Enter}');
		unmount();
		await wait(1);
		expect(saves).toHaveLength(1);
		expect(saves[0]).toMatchObject({ gameId: '1', foundWords: ['star'] });
		expect(saves[0].elapsedTime).toBeGreaterThanOrEqual(62);
	});

	it.each([
		['there is no saved game', () => Response.json({ state: null })],
		['the server has an error', () => new Response('', { status: 500 })]
	])('starts a new game when %s', async (_name, response) => {
		await open(response);
		expect(document.querySelectorAll('.letter-tile').length).toBeGreaterThan(0);
		await wait(1);
		expect(saves).toHaveLength(1);
		expect(saves[0]).toMatchObject({ gameId: String(NOW), gameStarted: false, foundWords: [] });
	});

	it('starts a new game when the network fails, and continues when a save fails', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const user = setup();
		await open(() => Promise.reject(new Error('offline')));
		expect(log).toHaveBeenCalledOnce();
		vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
		await wait(1);
		await user.click(screen.getByRole('button', { name: /start/i }));
		await wait(1);
		expect(input()).toBeDefined();
		log.mockRestore();
	});

	it('uses the default values for fields that are not in the saved game', async () => {
		await open(() => Response.json({ state: { gameId: '1' } }));
		expect(screen.getByRole('status').textContent).toContain('Generating');
		await open(() => Response.json({ state: { foundWords: ['star'] } }));
		await wait(1);
		expect(saves.at(-1)).toMatchObject({ gameId: String(NOW), foundWords: [] });
	});
});

describe('Spelwijze controls', () => {
	it('shows the loading state until the server answers', async () => {
		let answer = (_response: Response) => {};
		await open(() => new Promise((resolve) => (answer = resolve)));
		expect(screen.getByRole('status').textContent).toContain('Preparing the game');
		answer(Response.json({ state: SAVED }));
		await wait(0);
		expect(screen.queryByRole('status')).toBeNull();
		expect(input()).toBeDefined();
	});

	it('pauses to the welcome screen and saves the pause', async () => {
		const user = setup();
		await openSaved({ foundWords: ['star'] });
		await user.click(screen.getByRole('button', { name: /pause/i }));
		await wait(1);
		expect(saves.at(-1)).toMatchObject({ gamePaused: true, gameStarted: false });
		await user.click(screen.getByRole('button', { name: /continue/i }));
		expect(found()).toEqual(['star']);
		await wait(1);
		expect(saves.at(-1)).toMatchObject({ gamePaused: false, gameStarted: true });
	});

	it('gives new letters on the welcome screen and in the game', async () => {
		const user = setup();
		await openSaved({ gameStarted: false });
		await wait(3);
		await user.click(screen.getByRole('button', { name: /new letters/i }));
		await wait(1);
		expect(saves.at(-1)?.gameId).not.toBe('1');

		await user.click(screen.getByRole('button', { name: /start/i }));
		await user.click(screen.getByRole('button', { name: /new/i }));
		expect(document.querySelector('.welcome-screen')).not.toBeNull();
	});
});
