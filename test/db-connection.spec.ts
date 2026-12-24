import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { sql } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { env } = vi.hoisted(() => ({ env: {} as Record<string, string | undefined> }));
vi.mock('$env/dynamic/private', () => ({ env }));

beforeEach(() => {
	vi.resetModules();
	Object.assign(env, { DATABASE_URL: undefined, DATABASE_POOL_MAX: undefined });
});

afterEach(() => {
	vi.restoreAllMocks();
});

const load = () => import('../src/lib/server/db');

describe('database connection', () => {
	it('needs a database address only for the first query, not for the import', async () => {
		const { db } = await load();
		expect(() => db.execute(sql`select 1`)).toThrow('DATABASE_URL');
	});

	it.each([
		['1', 1],
		[undefined, 10]
	])('uses one pool for all queries, with the size %s', async (max, expected) => {
		const client = await PGlite.create();
		const server = new PGLiteSocketServer({ db: client, port: 0, host: '127.0.0.1' });
		await server.start();
		const pools = new Set<pg.Pool>();
		const connect = pg.Pool.prototype.connect;
		vi.spyOn(pg.Pool.prototype, 'connect').mockImplementation(function (
			this: pg.Pool,
			...args: unknown[]
		) {
			pools.add(this);
			return Reflect.apply(connect, this, args);
		});
		env.DATABASE_URL = `postgres://postgres@${server.getServerConn()}/postgres`;
		env.DATABASE_POOL_MAX = max;

		const { db, schema } = await load();
		for (const value of [1, 2]) {
			expect((await db.execute(sql`select ${value}::int as value`)).rows).toEqual([{ value }]);
		}
		// A property that is not a function.
		expect(Object.keys(db.query)).toContain('users');
		expect(schema.users).toBeDefined();

		expect(pools.size).toBe(1);
		const [pool] = pools;
		expect(pool.options.max).toBe(expected);
		await pool.end();
		await server.stop();
		await client.close();
	});
});

describe('database schema', () => {
	it('deletes the game data with its user, but only unlinks the users of an identity', async () => {
		const { gameResults, gameStates, users } = (await load()).schema;
		const rules = [users, gameStates, gameResults].map((table) => {
			const { name, foreignKeys } = getTableConfig(table);
			const [key] = foreignKeys;
			return [name, getTableConfig(key.reference().foreignTable).name, key.onDelete];
		});
		expect(rules).toEqual([
			['users', 'identities', 'set null'],
			['game_states', 'users', 'cascade'],
			['game_results', 'users', 'cascade']
		]);
	});

	it('permits one saved game for each user, game, and variant', async () => {
		const { gameStates } = (await load()).schema;
		const [key] = getTableConfig(gameStates).primaryKeys;
		expect(key.columns.map(({ name }) => name)).toEqual(['user_id', 'game', 'locale']);
	});
});
