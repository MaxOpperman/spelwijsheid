import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { gameResults, gameStates, users, type User } from '../src/lib/server/db/schema';
import { generatePuzzle, QueensGame, type SavedBoard } from '../src/routes/queens/game';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

const { dbProxy, setReal } = createDbProxy();
vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

const spelwijze = await import('../src/routes/api/games/spelwijze/+server');
const queens = await import('../src/routes/api/games/queens/+server');

let client: PGlite;
let db: Awaited<ReturnType<typeof createMigratedDb>>['db'];
let user: User;
let uid: string;
let cookies: Map<string, string>;

beforeAll(async () => {
	({ client, db } = await createMigratedDb());
	setReal(db);
});

afterAll(async () => {
	await client.close();
});

beforeEach(async () => {
	await client.exec('TRUNCATE TABLE users CASCADE;');
	[user] = await db.insert(users).values({}).returning();
	uid = user.id;
	cookies = new Map();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

function makeEvent(body?: unknown, query = '', locals: App.Locals = { uid, user }) {
	const text = typeof body === 'string' ? body : JSON.stringify(body);
	return {
		locals,
		cookies: {
			get: (name: string) => cookies.get(name),
			set: (name: string, value: string) => cookies.set(name, value)
		},
		url: new URL(`http://localhost/${query}`),
		request: new Request('http://localhost/', { method: 'POST', body: text })
	} as never;
}

const saveRaw = (game: string, state: unknown, locale = '') =>
	db.insert(gameStates).values({ userId: uid, game, locale, state });

const post = async (route: typeof queens, body: unknown) =>
	(await route.POST(makeEvent(body))).status;
const load = async (route: typeof queens, query?: string) =>
	(await route.GET(makeEvent('', query))).json();

describe('/api/games/spelwijze', () => {
	const state = {
		gameId: '1',
		chars: ['a', 'b', '', ''],
		foundWords: ['ab'],
		gameStarted: true,
		gameComplete: false,
		gamePaused: false,
		score: 0,
		timeStarted: 1000,
		pausedTime: 0,
		pauseStartTime: null,
		elapsedTime: 3
	};
	const complete = { ...state, foundWords: ['ab', 'aba'], gameComplete: true, score: 120 };

	it('keeps the state of each locale separate', async () => {
		await spelwijze.POST(makeEvent(state, '?locale=nl-NL'));
		expect(await load(spelwijze, '?locale=nl-NL')).toEqual({ state });
		expect(await load(spelwijze)).toEqual({ state: null });
	});

	it.each([null, 'not json', [], 'null', { ...state, score: 'x' }])(
		'rejects the body %j with 400',
		async (body) => {
			expect(await post(spelwijze, body)).toBe(400);
			expect(await db.select().from(gameStates)).toEqual([]);
		}
	);

	it.each([
		{ ...state, foundWords: Array(1001).fill('ab') },
		{ ...state, foundWords: Array(1000).fill('é'.repeat(30)) },
		{ ...state, foundWords: ['x'.repeat(65)] },
		{ ...state, foundWords: ['a b'] },
		{ ...state, gameId: 'x'.repeat(65) },
		{ ...state, elapsedTime: 1e300 }
	])('rejects a state above a limit (%#)', async (body) => {
		expect(await post(spelwijze, body)).toBe(400);
		expect(await db.select().from(gameStates)).toEqual([]);
	});

	it('rejects a locale that the app does not support', async () => {
		for (const locale of ['', 'xx-XX', 'nl-nl', 'x'.repeat(5000)]) {
			const query = `?locale=${locale}`;
			expect((await spelwijze.POST(makeEvent(state, query))).status).toBe(400);
			expect((await spelwijze.GET(makeEvent('', query))).status).toBe(400);
		}
		expect(await db.select().from(gameStates)).toEqual([]);
	});

	it('adds a user for a new visitor only after the start of the game', async () => {
		const locals: App.Locals = { uid: crypto.randomUUID() };
		const send = async (body: object) => (await spelwijze.POST(makeEvent(body, '', locals))).status;
		const notStarted = { ...state, foundWords: [], gameStarted: false };

		expect(await send(notStarted)).toBe(200);
		expect(cookies.size).toBe(0);
		expect(await db.select().from(users)).toHaveLength(1);

		expect(await send({ ...notStarted, gameStarted: true })).toBe(200);
		expect(cookies.get('uid')).toBe(locals.uid);
		expect(await db.select().from(users)).toHaveLength(2);
		expect(await db.select().from(gameStates)).toMatchObject([{ userId: locals.uid }]);
	});

	it.each(['gamePaused', 'gameComplete'])('adds a user for a game with %s', async (field) => {
		const locals: App.Locals = { uid: crypto.randomUUID() };
		const body = { ...state, foundWords: [], gameStarted: false, [field]: true };
		await spelwijze.POST(makeEvent(body, '', locals));
		expect(await db.select().from(users)).toHaveLength(2);
	});

	it('does not open a completed game again, but accepts a new game', async () => {
		expect(await post(spelwijze, state)).toBe(200);
		expect(await post(spelwijze, complete)).toBe(200);

		expect(await post(spelwijze, state)).toBe(409);
		expect(await load(spelwijze)).toEqual({ state: complete });

		expect(await post(spelwijze, complete)).toBe(200);
		expect(await post(spelwijze, { ...state, gameId: '2' })).toBe(200);
		expect(await load(spelwijze)).toEqual({ state: { ...state, gameId: '2' } });
	});

	it('loads an old state, and starts a new game for an invalid state', async () => {
		await saveRaw('spelwijze', { ...state, elapsedTime: -1 }, 'en-US');
		expect(await load(spelwijze)).toEqual({ state: { ...state, elapsedTime: 0 } });

		await db.delete(gameStates);
		await saveRaw('spelwijze', { found: ['kaas'] }, 'en-US');
		expect(await load(spelwijze)).toEqual({ state: null });
		expect(await post(spelwijze, state)).toBe(200);
	});
});

describe('/api/games/queens', () => {
	/** Make a new puzzle, a board with one cross, and the solved board. */
	function createBoards(size = 6): Record<'empty' | 'started' | 'solved', SavedBoard> {
		const puzzle = generatePuzzle(size);
		const game = new QueensGame(puzzle);
		const empty = game.serialize();
		game.setCross(0, 0, true);
		const started = game.serialize();
		game.clear();
		for (const { row, col } of puzzle.solution) puzzle.board[row][col].state = 'queen';
		return { empty, started, solved: game.serialize() };
	}

	const NO_GAME = { game: null, pausedTime: 0, completionTime: null, sizes: [] };
	const readResults = () => db.select().from(gameResults);

	it('saves a game with its time, and reads it back', async () => {
		const { empty, started } = createBoards();
		expect(await load(queens)).toEqual(NO_GAME);
		expect(await post(queens, { type: 'new', game: empty })).toBe(200);
		expect(await post(queens, { type: 'save', game: started, pausedTime: 7.5 })).toBe(200);
		expect(await load(queens)).toEqual({ ...NO_GAME, game: started, pausedTime: 7.5 });

		// A save without a time, and a repeated start, keep the time and the board.
		expect(await post(queens, { type: 'save', game: started })).toBe(200);
		expect(await post(queens, { type: 'new', game: empty })).toBe(200);
		expect(await load(queens)).toEqual({ ...NO_GAME, game: started, pausedTime: 7.5 });
	});

	it('adds a user for a new visitor only after the first mark', async () => {
		const { empty, started, solved } = createBoards();
		const locals: App.Locals = { uid: crypto.randomUUID() };
		const send = async (body: object) => (await queens.POST(makeEvent(body, '', locals))).status;

		expect(await send({ type: 'new', game: empty })).toBe(200);
		expect(await send({ type: 'save', game: empty, pausedTime: 3 })).toBe(200);
		expect(await send({ type: 'complete', game: solved, time: 3 })).toBe(409);
		expect(await (await queens.GET(makeEvent('', '', locals))).json()).toEqual(NO_GAME);
		expect(cookies.size).toBe(0);
		expect(await db.select().from(users)).toHaveLength(1);

		expect(await send({ type: 'save', game: started })).toBe(200);
		expect(cookies.get('uid')).toBe(locals.uid);
		expect(await send({ type: 'complete', game: solved, time: 3 })).toBe(200);
		expect(await readResults()).toMatchObject([{ userId: locals.uid }]);
	});

	it('rejects a body above the size limit', async () => {
		const { empty } = createBoards();
		const body = { type: 'new', game: empty, extra: 'x'.repeat(5000) };
		expect(await post(queens, body)).toBe(400);
		expect(await db.select().from(gameStates)).toEqual([]);
	});

	it('keeps the regions of the largest board', async () => {
		const { empty } = createBoards(12);
		await post(queens, { type: 'new', game: empty });
		expect((await load(queens)).game).toEqual(empty);
	});

	it('records a solved board, and calculates the times from the results', async () => {
		for (const [size, time] of [
			[6, 42],
			[6, 10.5],
			[7, 60]
		]) {
			const { empty, solved } = createBoards(size);
			await post(queens, { type: 'new', game: empty });
			expect(await post(queens, { type: 'complete', game: solved, time })).toBe(200);
			expect(await load(queens)).toMatchObject({ game: solved, completionTime: time });
		}
		const { sizes } = await load(queens);
		expect(sizes).toHaveLength(2);
		expect(sizes).toContainEqual({ size: 6, count: 2, totalTime: 52.5, fastestTime: 10.5 });
		expect(sizes).toContainEqual({ size: 7, count: 1, totalTime: 60, fastestTime: 60 });
	});

	it('creates one result for simultaneous completions, and keeps the first time', async () => {
		const { empty, started, solved } = createBoards();
		await post(queens, { type: 'new', game: empty });
		const complete = (time: number) => post(queens, { type: 'complete', game: solved, time });
		expect(await Promise.all([complete(5), complete(6)])).toEqual([200, 200]);
		expect(await readResults()).toMatchObject([{ won: true, durationMs: 5000, locale: '6' }]);

		// A late save must not open the completed game again.
		expect(await post(queens, { type: 'save', game: started })).toBe(409);
		expect(await load(queens)).toMatchObject({ game: solved, completionTime: 5 });
	});

	it('rejects a board that is not solved, or that is not from the active game', async () => {
		const { empty, started, solved } = createBoards();
		const other = createBoards();
		expect(await post(queens, { type: 'complete', game: solved, time: 5 })).toBe(409);
		await post(queens, { type: 'new', game: empty });

		expect(await post(queens, { type: 'complete', game: started, time: 5 })).toBe(400);
		expect(await post(queens, { type: 'complete', game: other.solved, time: 5 })).toBe(409);
		expect(await post(queens, { type: 'save', game: other.started })).toBe(409);
		expect(await readResults()).toEqual([]);
		expect(await load(queens)).toEqual({ ...NO_GAME, game: empty });
	});

	it('accepts a save of a new game if the request at its start did not arrive', async () => {
		const first = createBoards();
		const second = createBoards();
		expect(await post(queens, { type: 'save', game: first.empty })).toBe(200);
		await post(queens, { type: 'complete', game: first.solved, time: 5 });
		expect(await post(queens, { type: 'save', game: second.started })).toBe(200);
		expect(await load(queens)).toMatchObject({ game: second.started, completionTime: null });
	});

	it('reads an old result without a time', async () => {
		await db.insert(gameResults).values({ userId: uid, game: 'queens', locale: '8', won: true });
		expect((await load(queens)).sizes).toEqual([
			{ size: 8, count: 1, totalTime: 0, fastestTime: 0 }
		]);
	});

	it.each([0, -1, 1e12, '5', null])('rejects the time %j', async (time) => {
		const { empty, solved } = createBoards();
		await post(queens, { type: 'new', game: empty });
		expect(await post(queens, { type: 'complete', game: solved, time })).toBe(400);
		expect(await readResults()).toEqual([]);
	});

	it.each([null, 'not json', {}, { type: 'save', game: 'BOARD' }])(
		'rejects the body %j',
		async (body) => {
			expect(await post(queens, body)).toBe(400);
		}
	);

	it('rejects an unknown type and an invalid paused time', async () => {
		const { empty } = createBoards();
		expect(await post(queens, { type: 'other', game: empty })).toBe(400);
		expect(await post(queens, { type: 'save', game: empty, pausedTime: -1 })).toBe(400);
		expect(await db.select().from(gameStates)).toEqual([]);
	});

	it('continues an old game, and records its result', async () => {
		const { empty, solved } = createBoards();
		const text = `6|${empty.cells.join()}|${empty.regions.map((r) => r.join('')).join()}|1000|0`;
		await saveRaw('queens', { game: text, meta: { pausedTime: 3, lastCompletionTime: null } });
		expect(await load(queens)).toEqual({ ...NO_GAME, game: empty, pausedTime: 3 });
		expect(await post(queens, { type: 'complete', game: solved, time: 9 })).toBe(200);
		expect(await readResults()).toHaveLength(1);
	});

	it('starts a new game for an invalid state', async () => {
		await saveRaw('queens', 'BOARD-DATA');
		expect(await load(queens)).toEqual(NO_GAME);
		expect(await post(queens, { type: 'new', game: createBoards().empty })).toBe(200);
		expect((await load(queens)).game).not.toBeNull();
	});
});
