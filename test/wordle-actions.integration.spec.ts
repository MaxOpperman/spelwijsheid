import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

const { dbProxy, setReal } = createDbProxy();

vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

// A small word list replaces the downloaded dictionary, so the games are predictable.
const { WORDS } = vi.hoisted(() => ({
	WORDS: ['apple', 'brick', 'cloud', 'dwarf', 'eight', 'fudge', 'ghost']
}));
vi.mock('$lib/words.server.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('../src/lib/words.server')>()),
	getWordleWords: () => WORDS
}));

const store = await import('../src/lib/server/user');
const wordle = await import('../src/routes/wordle/+page.server');
const impossible = await import('../src/routes/wordle-impossible/+page.server');

const ANSWER = WORDS[0];
const WRONG_WORDS = WORDS.slice(1);
const WORDLE_KEY = 'en-US-5';
const IMPOSSIBLE_KEY = '5';

type Fields = Record<string, string | string[]>;

let client: PGlite;
let uid: string;

/** Make a request event with the parts that the page server uses. */
function makeEvent(fields: Fields = {}) {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) {
		for (const item of [value].flat()) body.append(name, item);
	}
	return {
		locals: { uid, user: undefined },
		request: new Request('http://localhost/', { method: 'POST', body }),
		cookies: { get: () => undefined, set: () => {} }
	} as never;
}

const guess = (word: string) => makeEvent({ guess: [...word] });
const press = (key: string) => makeEvent({ key });

const loadWordle = async () => (await wordle.load(makeEvent()))!;
const loadImpossible = async () => (await impossible.load(makeEvent()))!;

const resultCount = async () => (await client.query('SELECT id FROM game_results')).rows.length;

async function playWordle(words: string[]) {
	for (const word of words) {
		expect(await wordle.actions.enter(guess(word))).toBeUndefined();
	}
}

/** Guess each word until the game ends. Return the number of guesses. */
async function winImpossible() {
	for (const word of WORDS) {
		await impossible.actions.enter(guess(word));
		const page = await loadImpossible();
		if (page.endTime) return page.guesses.length;
	}
	throw new Error('The game did not end.');
}

beforeAll(async () => {
	const created = await createMigratedDb();
	client = created.client;
	setReal(created.db);
});

afterAll(async () => {
	await client.close();
});

beforeEach(async () => {
	await client.exec('TRUNCATE TABLE users CASCADE;');
	uid = (await store.getOrCreateUser(undefined)).id;
	// The random index 0 selects the first word as the answer.
	vi.spyOn(Math, 'random').mockReturnValue(0);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('Wordle statistics', () => {
	it('keeps the totals of a won game and a lost game', async () => {
		await playWordle([WRONG_WORDS[0], ANSWER]);
		await wordle.actions.restart(makeEvent());

		expect((await loadWordle()).stats).toEqual({
			currentStreak: 1,
			maxStreak: 1,
			gamesPlayed: 1,
			gamesWon: 1,
			guessDistribution: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 0, 6: 0 }
		});

		await playWordle(WRONG_WORDS);
		await wordle.actions.restart(makeEvent());

		expect((await loadWordle()).stats).toEqual({
			currentStreak: 0,
			maxStreak: 1,
			gamesPlayed: 2,
			gamesWon: 1,
			guessDistribution: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 0, 6: 0 }
		});
	});

	it.each([
		['object', (stats: object) => stats],
		['JSON string', (stats: object) => JSON.stringify(stats)]
	])('continues from a saved %s', async (_format, save) => {
		const saved = {
			currentStreak: 2,
			maxStreak: 3,
			gamesPlayed: 5,
			gamesWon: 4,
			guessDistribution: { 1: 0, 2: 1, 3: 3, 4: 0, 5: 0, 6: 0 }
		};
		await store.setGameState(uid, 'wordle-stats', save(saved), WORDLE_KEY);
		expect((await loadWordle()).stats).toEqual(saved);

		await playWordle([ANSWER]);
		await wordle.actions.restart(makeEvent());

		expect((await loadWordle()).stats).toEqual({
			currentStreak: 3,
			maxStreak: 3,
			gamesPlayed: 6,
			gamesWon: 5,
			guessDistribution: { 1: 1, 2: 1, 3: 3, 4: 0, 5: 0, 6: 0 }
		});
	});
});

describe('Wordle game end', () => {
	const endedGames: [string, string[]][] = [
		['lost', WRONG_WORDS],
		['won', [ANSWER]],
		['won with the last guess', [...WRONG_WORDS.slice(0, 5), ANSWER]]
	];

	describe.each(endedGames)('after a %s game', (_name, words) => {
		it.each([
			['a guess', () => wordle.actions.enter(guess(ANSWER))],
			['an unknown word', () => wordle.actions.enter(guess('zzzzz'))],
			['a letter', () => wordle.actions.update(press('a'))],
			['backspace', () => wordle.actions.update(press('backspace'))]
		])('rejects %s and keeps the state', async (_input, send) => {
			await playWordle(words);
			const savedBefore = await store.getGameState(uid, 'wordle', WORDLE_KEY);
			const pageBefore = await loadWordle();

			expect(await send()).toMatchObject({ status: 400, data: { gameOver: true } });

			expect(await store.getGameState(uid, 'wordle', WORDLE_KEY)).toEqual(savedBefore);
			expect(await loadWordle()).toEqual(pageBefore);
		});
	});

	it('keeps the answer and the word list on the server until the end', async () => {
		await playWordle(WRONG_WORDS.slice(0, 5));
		expect(JSON.stringify(await loadWordle())).not.toContain(ANSWER);
		await playWordle(WRONG_WORDS.slice(5));
		expect((await loadWordle()).answer).toBe(ANSWER);
	});

	it('accepts keys and guesses again after a restart', async () => {
		await playWordle(WRONG_WORDS);
		expect((await loadWordle()).answer).toBe(ANSWER);
		await wordle.actions.restart(makeEvent());

		expect(await wordle.actions.update(press('b'))).toBeUndefined();
		expect(await wordle.actions.update(press('r'))).toBeUndefined();
		expect(await wordle.actions.update(press('backspace'))).toBeUndefined();
		expect((await loadWordle()).guesses[0]).toBe('b');

		await playWordle([ANSWER]);
		expect((await loadWordle()).answers).toEqual(['xxxxx']);
	});

	it('rejects an unknown word and an empty key during a game', async () => {
		expect(await wordle.actions.enter(guess('zzzzz'))).toMatchObject({
			status: 400,
			data: { badGuess: true }
		});
		expect(await wordle.actions.update(makeEvent())).toMatchObject({
			status: 400,
			data: { badGuess: true }
		});
	});
});

describe('Impossible Wordle statistics', () => {
	it('keeps the totals of two games', async () => {
		const first = await winImpossible();
		// A second load of the same finished game must not count it again.
		expect((await loadImpossible()).stats.gamesPlayed).toBe(1);
		await impossible.actions.restart(makeEvent());

		const second = await winImpossible();
		await impossible.actions.restart(makeEvent());

		const { stats } = await loadImpossible();
		expect(second).toBe(first);
		expect(stats).toMatchObject({
			gamesPlayed: 2,
			totalCorrectGuesses: 2,
			guessDistribution: { [first]: 2 }
		});
		expect(stats.bestTime).toBeLessThanOrEqual(stats.totalTime);
		expect(await resultCount()).toBe(2);
	});

	it.each([
		['object', (stats: object) => stats],
		['JSON string', (stats: object) => JSON.stringify(stats)]
	])('continues from a saved %s', async (_format, save) => {
		const saved = {
			totalCorrectGuesses: 4,
			bestTime: 0,
			totalTime: 9000,
			gamesPlayed: 4,
			guessDistribution: { 9: 4 }
		};
		await store.setGameState(uid, 'wordle-impossible-stats', save(saved), IMPOSSIBLE_KEY);
		expect((await loadImpossible()).stats).toEqual(saved);

		const guesses = await winImpossible();

		expect((await loadImpossible()).stats).toMatchObject({
			totalCorrectGuesses: 5,
			bestTime: 0,
			gamesPlayed: 5,
			guessDistribution: { 9: 4, [guesses]: 1 }
		});
	});
});

describe('Impossible Wordle game end', () => {
	it.each([
		['a guess', ANSWER],
		['an unknown word', 'zzzzz']
	])('rejects %s after a win and keeps the state', async (_input, word) => {
		await winImpossible();
		const savedBefore = await store.getGameState(uid, 'wordle-impossible', IMPOSSIBLE_KEY);
		const pageBefore = await loadImpossible();

		expect(await impossible.actions.enter(guess(word))).toMatchObject({
			status: 400,
			data: { gameOver: true }
		});

		expect(await store.getGameState(uid, 'wordle-impossible', IMPOSSIBLE_KEY)).toEqual(savedBefore);
		expect(await loadImpossible()).toEqual(pageBefore);
	});

	it('has no guess limit, and accepts a guess after a restart', async () => {
		for (let i = 0; i < 8; i += 1) {
			await impossible.actions.enter(guess(WORDS[1]));
		}
		expect((await loadImpossible()).guesses).toHaveLength(8);
		await winImpossible();
		await impossible.actions.restart(makeEvent());

		expect(await impossible.actions.enter(guess(WORDS[1]))).toBeUndefined();
		expect((await loadImpossible()).guesses).toEqual([WORDS[1]]);
	});

	it('rejects an unknown word during a game', async () => {
		expect(await impossible.actions.enter(guess('zzzzz'))).toMatchObject({
			status: 400,
			data: { badGuess: true }
		});
	});
});
