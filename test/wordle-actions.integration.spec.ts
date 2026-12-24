import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { gameResults, gameStates, users, type User } from '../src/lib/server/db/schema';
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
// Each word length uses the same array, so a test can change the list of the app.
// Thus the permitted words must not come from the cache of the module.
vi.mock('$lib/words.server.ts', () => ({
	getWordleWords: () => WORDS,
	getPermittedWords: (words: string[]) => new Set(words)
}));

const store = await import('../src/lib/server/user');
const { formatTime, getAverageTime } = await import('../src/routes/wordle-impossible/stats');
const { ImpossibleGame } = await import('../src/routes/wordle-impossible/game');
const wordle = await import('../src/routes/wordle/+page.server');
const impossible = await import('../src/routes/wordle-impossible/+page.server');

const ANSWER = WORDS[0];
const WRONG_WORDS = WORDS.slice(1);
const ALL_WORDS = [...WORDS];
const WORDLE_KEY = 'en-US-5';
const IMPOSSIBLE_KEY = '5';

type Fields = Record<string, string | string[]>;

let client: PGlite;
let db: Awaited<ReturnType<typeof createMigratedDb>>['db'];
let uid: string;
let user: User | undefined;
let cookies: Map<string, string>;

/** Make a request event with the parts that the page server uses. */
function makeEvent(fields: Fields = {}) {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) {
		for (const item of [value].flat()) body.append(name, item);
	}
	return {
		locals: { uid, user },
		request: new Request('http://localhost/', { method: 'POST', body }),
		cookies: {
			get: (name: string) => cookies.get(name),
			set: (name: string, value: string) => cookies.set(name, value)
		}
	} as never;
}

const guess = (word: string) => makeEvent({ guess: [...word] });
const press = (key: string) => makeEvent({ key });

const loadWordle = async () => (await wordle.load(makeEvent()))!;
const loadImpossible = async () => (await impossible.load(makeEvent()))!;

const readResults = () => db.select().from(gameResults);
const readStates = () => db.select().from(gameStates);

/** Save a state without the checks of the store, as an old version did. */
const saveRaw = (game: string, locale: string, state: unknown) =>
	db.insert(gameStates).values({ userId: uid, game, locale, state });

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
	({ client, db } = await createMigratedDb());
	setReal(db);
});

afterAll(async () => {
	await client.close();
});

beforeEach(async () => {
	await client.exec('TRUNCATE TABLE users CASCADE;');
	user = await store.getOrCreateUser(undefined);
	uid = user.id;
	cookies = new Map();
	// The random index 0 selects the first word as the answer.
	vi.spyOn(Math, 'random').mockReturnValue(0);
});

afterEach(() => {
	WORDS.splice(0, WORDS.length, ...ALL_WORDS);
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

	it('shows the result at the end of the game, and does not add it again at the restart', async () => {
		await playWordle([ANSWER]);
		const { stats } = await loadWordle();
		expect(stats).toMatchObject({ gamesPlayed: 1, gamesWon: 1, currentStreak: 1 });
		await wordle.actions.restart(makeEvent());
		expect((await loadWordle()).stats).toEqual(stats);
	});

	it('uses the results from before the guess count, and starts the distribution at zero', async () => {
		const old = [true, true, false, true].map((won, i) => ({
			userId: uid,
			game: 'wordle',
			locale: WORDLE_KEY,
			won,
			createdAt: new Date(2026, 1, i + 1)
		}));
		await db.insert(gameResults).values(old);
		expect((await loadWordle()).stats).toEqual({
			currentStreak: 1,
			maxStreak: 2,
			gamesPlayed: 4,
			gamesWon: 3,
			guessDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }
		});

		await playWordle([ANSWER]);
		expect((await loadWordle()).stats).toMatchObject({
			currentStreak: 2,
			gamesPlayed: 5,
			guessDistribution: { 1: 1 }
		});
	});

	it('records a restart of an unfinished game as a loss only after a guess', async () => {
		await wordle.actions.restart(makeEvent());
		await wordle.actions.update(press('a'));
		await wordle.actions.restart(makeEvent());
		expect(await readResults()).toEqual([]);

		await playWordle([WRONG_WORDS[0]]);
		await wordle.actions.restart(makeEvent());
		await wordle.actions.restart(makeEvent());
		expect(await readResults()).toMatchObject([{ won: false, guessCount: 1 }]);
	});
});

describe('Wordle requests at the same time', () => {
	// PGlite has one connection, so its transactions run one after the other. These
	// tests show that a request finds the result of the previous one. They do not
	// test the row lock, which does the same for the connections of PostgreSQL.
	it('creates one result for two winning guesses', async () => {
		await playWordle([WRONG_WORDS[0]]);
		const replies = await Promise.all([
			wordle.actions.enter(guess(ANSWER)),
			wordle.actions.enter(guess(ANSWER))
		]);
		expect(replies.filter((reply) => reply?.status === 400)).toHaveLength(1);
		expect(await readResults()).toMatchObject([{ won: true, guessCount: 2 }]);
		expect((await loadWordle()).answers).toHaveLength(2);
	});

	it('creates one result for two restarts', async () => {
		await playWordle([WRONG_WORDS[0]]);
		await Promise.all([wordle.actions.restart(makeEvent()), wordle.actions.restart(makeEvent())]);
		expect(await readResults()).toHaveLength(1);
	});

	it('does not store the end of a game if its result fails', async () => {
		await playWordle([WRONG_WORDS[0]]);
		await client.exec('ALTER TABLE game_results ADD CONSTRAINT no_win CHECK (NOT won);');
		await expect(wordle.actions.enter(guess(ANSWER))).rejects.toThrow();
		await client.exec('ALTER TABLE game_results DROP CONSTRAINT no_win;');
		expect((await loadWordle()).answers).toHaveLength(1);
	});
});

describe('Wordle saved games', () => {
	it('keeps the answer when the word list changes', async () => {
		await playWordle([WRONG_WORDS[0]]);
		WORDS.reverse();
		await playWordle([ANSWER]);
		expect((await loadWordle()).answers.at(-1)).toBe('xxxxx');
	});

	it('keeps the answer of an old game after its first load', async () => {
		await saveRaw('wordle', WORDLE_KEY, '2-brick gh    -___c_');
		expect(await loadWordle()).toMatchObject({
			guesses: ['brick', 'gh', '', '', '', ''],
			answers: ['___c_']
		});

		WORDS.reverse();
		await playWordle(['cloud']);
		expect(await readResults()).toMatchObject([{ won: true, guessCount: 2 }]);
	});

	it('records an old game that ended before the update at the restart', async () => {
		await saveRaw('wordle', WORDLE_KEY, '0-apple     -xxxxx');
		expect((await loadWordle()).answers).toEqual(['xxxxx']);
		await wordle.actions.restart(makeEvent());
		expect(await readResults()).toMatchObject([{ won: true, guessCount: 1 }]);
	});

	it.each([['99-     -'], [{ version: 1, answer: 5 }], [{ version: 9 }], [null], ['{"a":1}']])(
		'starts a new game if the saved state is %j',
		async (state) => {
			vi.spyOn(console, 'warn').mockImplementation(() => {});
			if (state === null) {
				await client.query(
					`INSERT INTO game_states (user_id, game, locale, state) VALUES ($1, 'wordle', $2, 'null')`,
					[uid, WORDLE_KEY]
				);
			} else {
				await saveRaw('wordle', WORDLE_KEY, state);
			}
			expect((await loadWordle()).answers).toEqual([]);
			await playWordle([ANSWER]);
			expect((await loadWordle()).answers).toEqual(['xxxxx']);
		}
	);
});

describe('changeLength', () => {
	it.each([
		['wordle-length', wordle],
		['wordle-impossible-length', impossible]
	])('stores the selected length in the cookie %s', async (name, page) => {
		const set = vi.fn();
		const event = makeEvent({ length: '6' }) as { cookies: { set: unknown } };
		event.cookies.set = set;
		await page.actions.changeLength(event as never);
		expect(set).toHaveBeenCalledWith(name, '6', { path: '/' });

		for (const length of ['8', '5.0', '', '5; Path=/x']) {
			const other = makeEvent({ length });
			expect(await page.actions.changeLength(other)).toMatchObject({ status: 400 });
		}
		expect(await page.actions.changeLength(makeEvent())).toMatchObject({ status: 400 });
		expect(cookies.size).toBe(0);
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
			const savedBefore = await readStates();
			const pageBefore = await loadWordle();

			expect(await send()).toMatchObject({ status: 400, data: { gameOver: true } });

			expect(await readStates()).toEqual(savedBefore);
			expect(await loadWordle()).toEqual(pageBefore);
		});
	});

	it('keeps the answer and the word list on the server until the end', async () => {
		await playWordle(WRONG_WORDS.slice(0, 5));
		expect(JSON.stringify(await loadWordle())).not.toContain(ANSWER);
		await playWordle(WRONG_WORDS.slice(5));
		expect((await loadWordle()).answer).toBe(ANSWER);
	});

	it.each(['ab', '-xxxxx xxxxx', '-', ' ', 'A', '1', 'Backspace'])(
		'rejects the key %j and keeps the state',
		async (key) => {
			await wordle.actions.update(press('b'));
			const before = await readStates();
			expect(await wordle.actions.update(press(key))).toMatchObject({
				status: 400,
				data: { badGuess: true }
			});
			expect(await readStates()).toEqual(before);
		}
	);

	it('rejects a letter when the row is full', async () => {
		for (const key of 'brick') expect(await wordle.actions.update(press(key))).toBeUndefined();
		expect(await wordle.actions.update(press('s'))).toMatchObject({ status: 400 });
		expect((await loadWordle()).guesses[0]).toBe('brick');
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
		expect(await readResults()).toHaveLength(2);
	});

	it('uses the results from before the guess count', async () => {
		const old = { userId: uid, game: 'wordle-impossible', locale: IMPOSSIBLE_KEY, won: true };
		await db.insert(gameResults).values([
			{ ...old, durationMs: 4000 },
			{ ...old, durationMs: 5000 }
		]);
		expect((await loadImpossible()).stats).toEqual({
			totalCorrectGuesses: 2,
			bestTime: 4000,
			totalTime: 9000,
			gamesPlayed: 2,
			guessDistribution: {}
		});
	});

	it('shows the average and the best time only after a win', () => {
		const stats = { bestTime: null, gamesPlayed: 0, guessDistribution: {} };
		expect(getAverageTime({ ...stats, totalCorrectGuesses: 0, totalTime: 0 })).toBeNull();
		expect(getAverageTime({ ...stats, totalCorrectGuesses: 2, totalTime: 3000 })).toBe(1500);
		expect([formatTime(null), formatTime(1500)]).toEqual(['--', '1.5s']);
	});

	it('has no result for an unfinished game', async () => {
		await impossible.actions.enter(guess(WORDS[1]));
		await impossible.actions.restart(makeEvent());
		expect(await readResults()).toEqual([]);
	});
});

describe('Impossible Wordle saved games', () => {
	it('continues an old game', async () => {
		await saveRaw('wordle-impossible', IMPOSSIBLE_KEY, '1000-brick-_____');
		expect(await loadImpossible()).toMatchObject({
			guesses: ['brick'],
			startTime: 1000,
			answer: null
		});
		await winImpossible();
		expect(await readResults()).toHaveLength(1);
	});

	it('shows an old won game, and does not record it again', async () => {
		await saveRaw('wordle-impossible', IMPOSSIBLE_KEY, '1000-brick apple-_____ xxxxx-3000');
		// The word of a won game can disappear from the word list.
		WORDS.splice(0, 1);
		expect(await loadImpossible()).toMatchObject({ answer: 'apple', endTime: 3000 });
		await impossible.actions.restart(makeEvent());
		expect(await readResults()).toEqual([]);
	});

	it.each([
		['the state is not valid', '1000-brick-__'],
		['no word agrees with the patterns', '1000-brick-xxxx_']
	])('starts a new game if %s', async (_name, state) => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		await saveRaw('wordle-impossible', IMPOSSIBLE_KEY, state);
		expect((await loadImpossible()).guesses).toEqual([]);
		expect(await impossible.actions.enter(guess(WORDS[1]))).toBeUndefined();
		expect((await loadImpossible()).guesses).toEqual([WORDS[1]]);
	});
});

describe('Impossible Wordle game end', () => {
	it.each([
		['a guess', ANSWER],
		['an unknown word', 'zzzzz']
	])('rejects %s after a win and keeps the state', async (_input, word) => {
		await winImpossible();
		const savedBefore = await readStates();
		const pageBefore = await loadImpossible();

		expect(await impossible.actions.enter(guess(word))).toMatchObject({
			status: 400,
			data: { gameOver: true }
		});

		expect(await readStates()).toEqual(savedBefore);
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

describe('A visitor without a user', () => {
	const countUsers = () => db.$count(users);

	beforeEach(async () => {
		await client.exec('TRUNCATE TABLE users CASCADE;');
		uid = crypto.randomUUID();
		user = undefined;
	});

	it.each([
		['wordle', wordle],
		['wordle-impossible', impossible]
	])('gets a user with the first correct guess in %s', async (game, page) => {
		await page.load(makeEvent());
		expect(await page.actions.enter(guess('zzzzz'))).toMatchObject({ status: 400 });
		await page.actions.restart(makeEvent());
		expect(await countUsers()).toBe(0);
		expect(cookies.has('uid')).toBe(false);

		cookies.set('theme', 'dark');
		expect(await page.actions.enter(guess(WRONG_WORDS[0]))).toBeUndefined();

		expect(await db.select().from(users)).toMatchObject([{ id: uid, darkMode: true }]);
		expect(cookies.get('uid')).toBe(uid);
		expect(await readStates()).toMatchObject([{ userId: uid, game }]);
		// The next request has the cookie and continues the same game.
		await page.actions.enter(guess(WRONG_WORDS[1]));
		expect(await countUsers()).toBe(1);
		expect((await page.load(makeEvent()))!.answers).toHaveLength(2);
	});

	it('gets a user with the first letter without JavaScript', async () => {
		expect(await wordle.actions.update(press('-'))).toMatchObject({ status: 400 });
		expect(await countUsers()).toBe(0);
		await wordle.actions.update(press('a'));
		expect(await countUsers()).toBe(1);
	});
});

describe('Input limits of the Wordle games', () => {
	it('uses only a supported locale from the user or the cookie', async () => {
		cookies.set('locale', '../x');
		await playWordle([WRONG_WORDS[0]]);
		user = { ...user!, locale: 'old value' };
		cookies.set('locale', 'nl-NL');
		await playWordle([WRONG_WORDS[0]]);
		user = { ...user, locale: 'en-GB' };
		await playWordle([WRONG_WORDS[0]]);
		expect((await readStates()).map(({ locale }) => locale).sort()).toEqual([
			'en-GB-5',
			'en-US-5',
			'nl-NL-5'
		]);
	});

	it('rejects a body that is too large or is not a form', async () => {
		for (const page of [wordle, impossible]) {
			const large = makeEvent({ guess: Array(500).fill('a') });
			expect(await page.actions.enter(large)).toMatchObject({ status: 400 });
			const event = makeEvent() as { request: Request };
			for (const type of ['text/plain', 'multipart/form-data; boundary=x']) {
				const headers = { 'content-type': type };
				event.request = new Request('http://localhost', { method: 'POST', headers, body: '{' });
				expect(await page.actions.enter(event as never)).toMatchObject({ status: 400 });
			}
		}
		expect(await readStates()).toEqual([]);
	});

	it('uses five letters if the cookie has a different length', async () => {
		for (const value of ['3', 'x', '']) {
			cookies.set('wordle-length', value);
			cookies.set('wordle-impossible-length', value);
			expect((await loadWordle()).wordLength).toBe(5);
			expect((await loadImpossible()).wordLength).toBe(5);
		}
	});

	it('measures the time of an Impossible Wordle game until its end', async () => {
		const game = new ImpossibleGame(undefined, WORDS);
		const now = vi.spyOn(Date, 'now').mockReturnValue(game.startTime + 5000);
		expect(game.getElapsedTime()).toBe(5000);
		now.mockReturnValue(game.startTime + 7000);
		for (const word of WORDS) if (!game.isOver()) game.enter(word);
		now.mockReturnValue(game.startTime + 9000);
		expect(game.getElapsedTime()).toBe(7000);
	});

	it('stops an Impossible Wordle game before the state is too large', async () => {
		const guesses = Array(499).fill('brick');
		await saveRaw('wordle-impossible', IMPOSSIBLE_KEY, {
			version: 1,
			id: crypto.randomUUID(),
			startTime: 1,
			endTime: null,
			guesses,
			answers: Array(499).fill('_____')
		});
		expect(await impossible.actions.enter(guess('brick'))).toBeUndefined();
		expect(await impossible.actions.enter(guess('brick'))).toMatchObject({ status: 400 });
		expect((await loadImpossible()).guesses).toHaveLength(500);
	});
});
