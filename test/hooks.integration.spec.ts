import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

const { dbProxy, setReal } = createDbProxy();
const { environment } = vi.hoisted(() => ({ environment: { building: false, dev: false } }));

vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$app/environment', () => ({
	get building() {
		return environment.building;
	},
	get dev() {
		return environment.dev;
	}
}));

const { handle, init } = await import('../src/hooks.server');
const store = await import('../src/lib/server/user');
const { setConsent } = await import('../src/lib/server/data-lifecycle');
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

function request(path: string, uid?: string, routeId: string | null = null) {
	const cookies = new Map<string, string>(uid ? [['uid', uid]] : []);
	const event = {
		url: new URL(`http://localhost${path}`),
		route: { id: routeId },
		request: new Request(`http://localhost${path}`),
		getClientAddress: () => '203.0.113.7',
		cookies: {
			get: (name: string) => cookies.get(name),
			set: (name: string, value: string) => cookies.set(name, value)
		},
		locals: {} as App.Locals
	};
	const resolve = vi.fn(async () => new Response('page'));
	return { event, cookies, resolve, run: () => handle({ event, resolve } as never) };
}

describe('handle', () => {
	it('starts a session for a new visitor and stores no analytics data', async () => {
		const { event, cookies, run } = request('/');

		const response = await run();

		expect(await response.text()).toBe('page');
		expect(response.headers.get('accept-ch')).toContain('Sec-CH-UA-Arch');
		expect(cookies.get('uid')).toBe(event.locals.uid);
		expect(cookies.get('theme')).toBe('light');
		expect((await store.getOrCreateUser(event.locals.uid)).ip).toBeNull();
	});

	it('captures analytics data for a visitor with consent', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		await setConsent(id, { functional: true, analytics: true });
		await store.setDarkMode(id, true);
		const { cookies, run } = request('/', id);

		await run();

		expect(cookies.get('theme')).toBe('dark');
		await vi.waitFor(async () => {
			expect(await store.getOrCreateUser(id)).toMatchObject({ ip: '203.0.113.7', visitCount: 1 });
		});
	});

	it('answers the request if the background writes fail', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		await setConsent(id, { functional: true, analytics: true });
		const update = vi.fn(() => {
			throw new Error('no write access');
		});
		setReal(new Proxy(db, { get: (t, p) => (p === 'update' ? update : Reflect.get(t, p)) }));

		const response = await request('/', id).run();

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
