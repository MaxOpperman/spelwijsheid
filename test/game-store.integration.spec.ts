import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { gameResults, gameStates, users } from '../src/lib/server/db/schema';
import type { SavedState, StateSchema } from '../src/lib/server/games/store';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

const { dbProxy, setReal } = createDbProxy();
vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));

const store = await import('../src/lib/server/games/store');
const results = await import('../src/lib/server/games/results');

interface Counter {
	count: number;
}

const schema: StateSchema<Counter> = {
	game: 'counter',
	version: 2,
	keys: ['', 'a', 'b'],
	maxBytes: 30,
	parse: ({ count }) => (typeof count === 'number' ? { count } : null),
	parseOld: (value) => (typeof value === 'string' ? { count: value.length } : null)
};

let client: PGlite;
let db: Awaited<ReturnType<typeof createMigratedDb>>['db'];
let uid: string;

beforeAll(async () => {
	({ client, db } = await createMigratedDb());
	setReal(db);
});

afterAll(async () => {
	await client.close();
});

beforeEach(async () => {
	await client.exec('TRUNCATE TABLE users CASCADE;');
	[{ id: uid }] = await db.insert(users).values({}).returning();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const read = (key?: string): Promise<SavedState<Counter>> =>
	store.playerTransaction(uid, (tx) => store.readState(tx, uid, schema, key));
const write = (state: Counter, key?: string) =>
	store.playerTransaction(uid, (tx) => store.writeState(tx, uid, schema, state, key));
const saveRaw = (state: unknown) =>
	db.insert(gameStates).values({ userId: uid, game: 'counter', state });
const readRaw = async () => (await db.select().from(gameStates))[0]?.state;

describe('game store', () => {
	it('keeps the state of each variant separate', async () => {
		expect(await read('a')).toEqual({ status: 'none' });
		await write({ count: 1 }, 'a');
		await write({ count: 2 }, 'b');
		await write({ count: 3 }, 'a');
		expect(await read('a')).toEqual({ status: 'valid', state: { count: 3 } });
		expect(await read('b')).toEqual({ status: 'valid', state: { count: 2 } });

		await store.playerTransaction(uid, (tx) => store.clearState(tx, uid, 'counter', 'a'));
		expect(await read('a')).toEqual({ status: 'none' });
		expect(await read('b')).toMatchObject({ status: 'valid' });
	});

	it('stores the version, and stores an old state again in the current format', async () => {
		await saveRaw('four');
		expect(await read()).toEqual({ status: 'valid', state: { count: 4 } });
		expect(await readRaw()).toEqual({ version: 2, count: 4 });
		expect(await read()).toEqual({ status: 'valid', state: { count: 4 } });
	});

	it.each([
		['an unknown version', { version: 3, count: 1 }],
		['a wrong field', { version: 2, count: 'x' }],
		['an unreadable old format', { count: 1 }]
	])('reports %s as invalid, and does not change the row', async (_name, state) => {
		await saveRaw(state);
		expect(await read()).toEqual({ status: 'invalid' });
		expect(await readRaw()).toEqual(state);
		await write({ count: 1 });
		expect(await read()).toMatchObject({ status: 'valid' });
	});

	it('does not store a variant that the game does not have, or a state that is too large', async () => {
		await expect(write({ count: 1 }, 'c')).rejects.toThrow('counter');
		await expect(write({ count: 1.2345678901234567e100 })).rejects.toThrow('counter');
		expect(await readRaw()).toBeUndefined();
		expect(store.parseState({ ...schema, maxBytes: 11 }, { count: 1 })).toEqual({ count: 1 });
		expect(store.parseState({ ...schema, maxBytes: 10 }, { count: 1 })).toBeNull();
	});

	it('does not store an invalid state, and rolls back the transaction', async () => {
		await write({ count: 1 });
		await expect(
			store.playerTransaction(uid, async (tx) => {
				await store.writeState(tx, uid, schema, { count: 2 });
				await store.writeState(tx, uid, schema, { count: 'x' } as never);
			})
		).rejects.toThrow('counter');
		expect(await read()).toMatchObject({ state: { count: 1 } });
	});
});

const record = (result: Partial<Parameters<typeof results.recordResult>[2]> = {}) =>
	store.playerTransaction(uid, (tx) =>
		results.recordResult(tx, uid, {
			id: crypto.randomUUID(),
			game: 'wordle',
			key: 'a',
			won: true,
			...result
		})
	);

const readUser = async () => (await db.select().from(users).where(eq(users.id, uid)))[0];

describe('game results', () => {
	it('stores only one result for each game id', async () => {
		const id = crypto.randomUUID();
		await record({ id });
		await record({ id, won: false });
		expect(await db.select().from(gameResults)).toMatchObject([{ id, won: true }]);
	});

	it('limits a duration to the range of the column', async () => {
		await record({ durationMs: 1e12 });
		expect(await db.select().from(gameResults)).toMatchObject([
			{ durationMs: results.MAX_DURATION_MS }
		]);
	});

	it('returns no totals and zero streaks without results', async () => {
		expect(await results.getTotals(uid, 'wordle')).toEqual([]);
		expect(await results.getWinStreaks(uid, 'wordle', 'a')).toEqual({ current: 0, max: 0 });
		expect(await results.getGuessDistribution(uid, 'wordle', 'a')).toEqual({});
	});

	it('calculates the totals of each variant, with the times of won games only', async () => {
		await record({ durationMs: 3000 });
		await record({ durationMs: 1000 });
		await record({ durationMs: 10, won: false });
		await record({ key: 'b' });
		await record({ game: 'queens' });

		const a = { key: 'a', played: 3, won: 2, bestTimeMs: 1000, totalTimeMs: 4000 };
		const b = { key: 'b', played: 1, won: 1, bestTimeMs: null, totalTimeMs: 0 };
		const all = await results.getTotals(uid, 'wordle');
		expect(all.sort((x, y) => x.key.localeCompare(y.key))).toEqual([a, b]);
		expect(await results.getTotals(uid, 'wordle', 'a')).toEqual([a]);
	});

	it.each([
		['W', 1, 1],
		['L', 0, 0],
		['WWL', 0, 2],
		['WWLW', 1, 2],
		['LWLWWW', 3, 3],
		['WWWLLW', 1, 3]
	])('calculates the win streaks of %s', async (games, current, max) => {
		for (const game of games) await record({ won: game === 'W' });
		await record({ key: 'b' });
		expect(await results.getWinStreaks(uid, 'wordle', 'a')).toEqual({ current, max });
	});

	it('counts the guesses of won games, but not the old results', async () => {
		await record({ guessCount: 3 });
		await record({ guessCount: 3 });
		await record({ guessCount: 5 });
		await record({ guessCount: 6, won: false });
		await record();
		expect(await results.getGuessDistribution(uid, 'wordle', 'a')).toEqual({ 3: 2, 5: 1 });
	});
});

describe('daily streak', () => {
	const day = (offset: number) =>
		new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

	it('starts with the first result, and counts one day only one time', async () => {
		await record();
		await record({ won: false });
		expect(await readUser()).toMatchObject({
			currentStreak: 1,
			longestStreak: 1,
			lastStreakDate: day(0)
		});
	});

	it.each([
		['continues after yesterday', -1, 5, 5],
		['starts again after a longer gap', -2, 1, 4]
	])('%s', async (_name, last, currentStreak, longestStreak) => {
		await db.update(users).set({ currentStreak: 4, longestStreak: 4, lastStreakDate: day(last) });
		await record();
		expect(await readUser()).toMatchObject({ currentStreak, longestStreak });
	});
});
