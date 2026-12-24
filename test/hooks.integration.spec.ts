import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { DrizzleQueryError } from 'drizzle-orm';
import { users } from '../src/lib/server/db/schema';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

const { dbProxy, setReal } = createDbProxy();
const { environment } = vi.hoisted(() => ({ environment: { building: false, dev: false } }));

vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$app/paths', () => ({ base: '' }));
vi.mock('$app/environment', () => ({
	browser: false,
	get building() {
		return environment.building;
	},
	get dev() {
		return environment.dev;
	}
}));

const { handle, handleError, init } = await import('../src/hooks.server');
const store = await import('../src/lib/server/user');
const { WRITE_LIMITS } = await import('../src/lib/server/rate-limit');
const { setConsent } = await import('../src/lib/server/consent');
const { updatePreferences } = await import('../src/lib/server/preferences');
const { RETENTION_INTERVAL_MS, startRetentionSchedule } =
	await import('../src/lib/server/retention-schedule');

let client: PGlite;
let db: Awaited<ReturnType<typeof createMigratedDb>>['db'];

beforeAll(async () => {
	({ client, db } = await createMigratedDb());
});

afterAll(async () => {
	await client.close();
});

beforeEach(async () => {
	setReal(db);
	Object.assign(environment, { building: false, dev: false });
	await client.exec('TRUNCATE TABLE users, identities CASCADE;');
});

interface RequestOptions {
	method?: string;
	address?: string;
	headers?: HeadersInit;
	/** Whether the client router requests the data of a page. */
	isDataRequest?: boolean;
}

function request(
	path: string,
	uid?: string,
	routeId: string | null = null,
	{ method, address = '203.0.113.7', headers, isDataRequest = false }: RequestOptions = {}
) {
	const cookies = new Map<string, string>(uid ? [['uid', uid]] : []);
	const event = {
		url: new URL(`http://localhost${path}`),
		route: { id: routeId },
		isDataRequest,
		request: new Request(`http://localhost${path}`, { method, headers }),
		getClientAddress: () => address,
		cookies: {
			get: (name: string) => cookies.get(name),
			set: (name: string, value: string) => cookies.set(name, value)
		},
		locals: {} as App.Locals
	};
	const resolve = vi.fn(async () => new Response('page'));
	return { event, cookies, resolve, run: async () => handle({ event, resolve } as never) };
}

describe('handle', () => {
	const countUsers = async () => (await client.query('SELECT id FROM users')).rows.length;

	it('gives a new visitor no user and no cookie', async () => {
		const { event, cookies, run } = request('/');

		const response = await run();

		expect(await response.text()).toBe('page');
		expect(response.headers.get('accept-ch')).toContain('Sec-CH-UA-Arch');
		expect(event.locals.uid).toMatch(/^[0-9a-f-]{36}$/);
		expect(event.locals.user).toBeUndefined();
		expect(cookies.size).toBe(0);
		expect(await countUsers()).toBe(0);
	});

	it('does not add users for 100 requests for unknown paths', async () => {
		for (let i = 0; i < 100; i += 1) {
			const uid = [undefined, crypto.randomUUID(), "x'; DROP TABLE users; --"][i % 3];
			expect((await request(`/unknown/${i}`, uid).run()).status).toBe(200);
		}
		expect(await countUsers()).toBe(0);
	});

	it('does not use a malformed cookie, but keeps an unknown UUID', async () => {
		const malformed = request('/', 'abc');
		await malformed.run();
		expect(malformed.event.locals.uid).not.toBe('abc');
		// Simultaneous requests of a visitor whose user was deleted then add only one user.
		const unknown = request('/', crypto.randomUUID());
		await unknown.run();
		expect(unknown.event.locals.uid).toBe(unknown.cookies.get('uid'));
	});

	it('continues an existing session, and changes no theme without a choice', async () => {
		const user = await store.getOrCreateUser(undefined);
		const { event, cookies, run } = request('/', user.id);
		await run();
		expect(event.locals).toMatchObject({ uid: user.id, user: { id: user.id } });
		expect(cookies.get('uid')).toBe(user.id);
		expect(cookies.has('theme')).toBe(false);

		const second = request('/', user.id);
		second.cookies.set('theme', 'dark');
		await second.run();
		expect(second.cookies.get('theme')).toBe('light');
	});

	it.each([
		['a page', '/', null],
		['a scanner path', '/.env', null],
		['a word list', '/api/word-lists/a', '/api/word-lists/[name]/[locale]/[version]']
	])('adds the security headers to %s', async (_name, path, route) => {
		const { headers } = await request(path, undefined, route).run();
		expect(headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
		expect(headers.get('x-content-type-options')).toBe('nosniff');
		expect(headers.get('x-frame-options')).toBe('DENY');
		expect(headers.get('referrer-policy')).not.toBeNull();
		expect(headers.get('permissions-policy')).not.toBeNull();
	});

	it('keeps the policy that SvelteKit made for a page', async () => {
		const { resolve, run } = request('/');
		const headers = { 'content-security-policy': "script-src 'self'" };
		resolve.mockResolvedValue(new Response('page', { headers }));
		expect((await run()).headers.get('content-security-policy')).toBe("script-src 'self'");
	});

	it('captures analytics data for a visitor with consent', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		await setConsent(id, { functional: true, analytics: true });
		await updatePreferences(id, { darkMode: true });
		const { cookies, run } = request('/', id, '/');

		await run();

		expect(cookies.get('theme')).toBe('dark');
		await vi.waitFor(async () => {
			expect(await store.getOrCreateUser(id)).toMatchObject({ ip: '203.0.113.7', visitCount: 1 });
		});
	});

	describe('page navigation', () => {
		const ORIGIN = 'http://localhost';

		/** Do the requests of a visitor with consent, and return the visit count. */
		async function countVisits(...requests: Parameters<typeof request>[]) {
			const { id } = await store.getOrCreateUser(undefined);
			await setConsent(id, { functional: true, analytics: true });
			const updates = vi.spyOn(db, 'update');
			for (const [path, , route, options] of requests) {
				await request(path, id, route, options).run();
			}
			// The capture of each request starts with a query for the location.
			await new Promise((resolve) => setTimeout(resolve, 200));
			const statements = updates.mock.calls.length;
			updates.mockRestore();
			return { statements, visits: (await store.findUser(id))!.visitCount };
		}

		const data = (referer?: string): RequestOptions => ({
			isDataRequest: true,
			headers: referer ? { referer } : {}
		});

		it('adds one visit for a document or for the data of a different page', async () => {
			for (const options of [{}, data(), data(`${ORIGIN}/`), data('not a URL')]) {
				const { visits } = await countVisits(['/wordle', undefined, '/wordle', options]);
				expect(visits).toBe(1);
			}
		});

		it('adds no visit, and no write, for other requests', async () => {
			const result = await countVisits(
				['/api/session', undefined, '/api/session'],
				['/api/preferences', undefined, '/api/preferences', { method: 'POST' }],
				['/wordle', undefined, '/wordle', { method: 'POST' }],
				// The page loads its data again, for example after a guess.
				['/wordle', undefined, '/wordle', data(`${ORIGIN}/wordle?x=1`)],
				['/unknown', undefined, null]
			);
			expect(result).toEqual({ statements: 0, visits: 0 });
		});
	});

	it('answers the request if the background writes fail', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		await db.update(users).set({ lastSeen: new Date(0) });
		await setConsent(id, { functional: true, analytics: true });
		const update = vi.fn(() => {
			throw new Error('no write access');
		});
		setReal(new Proxy(db, { get: (t, p) => (p === 'update' ? update : Reflect.get(t, p)) }));

		const response = await request('/', id, '/').run();

		expect(response.status).toBe(200);
		// The last visit and the analytics data.
		await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
	});

	it('answers a scanner without a session', async () => {
		const { cookies, resolve, run } = request('/.env');
		expect((await run()).status).toBe(404);
		expect(resolve).not.toHaveBeenCalled();
		expect(cookies.size).toBe(0);
	});

	it('answers a word list request without a session, also for a known visitor', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		await setConsent(id, { functional: true, analytics: true });
		// Each use of the database fails.
		setReal({});
		const route = '/api/word-lists/[name]/[locale]/[version]';
		for (const uid of [undefined, id]) {
			const { event, cookies, run } = request('/api/word-lists/solver/nl-NL/1', uid, route);
			expect(await (await run()).text()).toBe('page');
			expect(cookies.get('uid')).toBe(uid);
			expect(cookies.has('theme')).toBe(false);
			expect(event.locals.uid).toBeUndefined();
		}
		setReal(db);
		expect((await client.query('SELECT id FROM users')).rows).toHaveLength(1);
		expect((await store.getOrCreateUser(id)).ip).toBeNull();
	});

	it('does not use the database during the build', async () => {
		environment.building = true;
		const { cookies, run } = request('/');
		expect(await (await run()).text()).toBe('page');
		expect(cookies.size).toBe(0);
	});
});

describe('write limits', () => {
	const write = (uid: string | undefined, address: string, headers?: HeadersInit) =>
		request('/api/preferences', uid, null, { method: 'POST', address, headers }).run();

	/** Send requests until the limit, and return the rejected response. */
	async function exceed(send: (i: number) => Promise<Response>, maximum: number) {
		for (let i = 0; i <= maximum; i += 1) {
			const response = await send(i);
			if (response.status === 429) return { response, accepted: i };
		}
		throw new Error('There is no limit.');
	}

	beforeEach(() => {
		// The time does not continue, so the limits do not recover during a test.
		vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('limits one session, but not a second visitor with the same address', async () => {
		const [first, second] = [
			await store.getOrCreateUser(undefined),
			await store.getOrCreateUser(undefined)
		];
		const { response, accepted } = await exceed(() => write(first.id, '192.0.2.1'), 500);
		expect(accepted).toBe(WRITE_LIMITS.session.burst);
		expect(response.headers.get('retry-after')).toBe('1');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		expect((await write(second.id, '192.0.2.1')).status).toBe(200);
		expect((await request('/', first.id).run()).status).toBe(200);

		vi.setSystemTime(Date.now() + 1000);
		expect((await write(first.id, '192.0.2.1')).status).toBe(200);
	});

	it('gives a form an action result', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		const headers = { 'x-sveltekit-action': 'true' };
		const { response } = await exceed(() => write(id, '192.0.2.2', headers), 500);
		expect(await response.json()).toEqual({ type: 'failure', status: 429 });
	});

	it('limits new visitors by address, also with new cookies', async () => {
		const send = (i: number) => write(i % 2 ? crypto.randomUUID() : undefined, '192.0.2.3');
		const { accepted } = await exceed(send, 500);
		expect(accepted).toBe(WRITE_LIMITS.newSession.burst);
		expect((await write(undefined, '192.0.2.4')).status).toBe(200);
		const { id } = await store.getOrCreateUser(undefined);
		expect((await write(id, '192.0.2.3')).status).toBe(200);
	});

	it('limits all writes of one address before it uses the database', async () => {
		setReal({});
		const send = (i: number) =>
			write(undefined, `2001:db8:0:1::${(i % 5000).toString(16)}`).catch(
				() => new Response('no database')
			);
		const { accepted } = await exceed(send, 5000);
		// The limit for new visitors is lower.
		expect(accepted).toBe(WRITE_LIMITS.newSession.burst);
		const users = Array.from({ length: 20 }, () => crypto.randomUUID());
		const known = (i: number) =>
			write(users[i % 20], '2001:db8:0:1::1').catch(() => new Response('no database'));
		// The rejected request also counted for the address.
		const used = accepted + 1;
		expect((await exceed(known, 5000)).accepted).toBe(WRITE_LIMITS.address.burst - used);
	});

	// The 3000 requests need more time on a busy computer.
	it('permits the saves of long games', async () => {
		const players = [];
		for (let i = 0; i < 10; i += 1) players.push((await store.getOrCreateUser(undefined)).id);
		for (let second = 0; second < 150; second += 1) {
			vi.setSystemTime(Date.now() + 1000);
			for (const id of players) {
				expect((await write(id, '192.0.2.5')).status).toBe(200);
				expect((await write(id, '192.0.2.5')).status).toBe(200);
			}
		}
	}, 90_000);
});

describe('handleError', () => {
	const report = (error: unknown, status: number) =>
		handleError({ error, status, event: request('/wordle').event, message: '' } as never);

	it('logs an error without the values of the request', () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		const cause = Object.assign(new Error('Key (id)=(secret)'), { code: '23505' });
		report(new DrizzleQueryError('insert into users values ($1)', ['secret'], cause), 500);
		const text = String(log.mock.calls[0]);
		expect(text).toContain('[500] GET /wordle');
		expect(text).toContain('insert into users');
		expect(text).toContain('23505');
		expect(text).toContain('hooks.integration.spec');
		expect(text).not.toContain('secret');
	});

	it('logs the full error only during development, and a client error in one line', () => {
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		environment.dev = true;
		const problem = new TypeError('details');
		report(problem, 500);
		expect(error).toHaveBeenCalledWith('[500] GET /wordle', problem);
		report(problem, 404);
		expect(warn).toHaveBeenCalledWith('[404] GET /wordle');
	});
});

describe('retention schedule', () => {
	let stop = () => {};

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
	});

	afterEach(() => {
		stop();
		stop = () => {};
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('runs at the start of the server and at least one time each day', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		expect(RETENTION_INTERVAL_MS).toBeLessThanOrEqual(24 * 60 * 60 * 1000);

		init();
		await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
		await client.exec('INSERT INTO identities DEFAULT VALUES;');
		vi.advanceTimersByTime(RETENTION_INTERVAL_MS);

		await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(2));
		expect(log.mock.calls[1][0]).toBe('Retention task: 0 expired, 0 inactive, 1 empty identities.');
	});

	it.each(['building', 'dev'] as const)('does not start if `%s` is true', (flag) => {
		environment[flag] = true;
		init();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('runs again after a run that failed, and can be stopped', async () => {
		const log = vi.spyOn(console, 'log').mockImplementation(() => {});
		const error = vi.spyOn(console, 'error').mockImplementation(() => {});
		setReal({
			update: () => {
				throw new Error('no database');
			}
		});

		stop = startRetentionSchedule();
		await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
		setReal(db);
		vi.advanceTimersByTime(RETENTION_INTERVAL_MS);
		await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));

		stop();
		expect(vi.getTimerCount()).toBe(0);
	});
});
