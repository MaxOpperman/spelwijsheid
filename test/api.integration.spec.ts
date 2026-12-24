import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

// Forwarding proxy installed in place of the real `./db` module (see
// user-store.integration.spec.ts for the rationale).
const { dbProxy, setReal } = createDbProxy();

vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
// analytics.ts (pulled in transitively) imports the SvelteKit `$env` virtual
// module, which has no resolver in the plain node test environment.
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

const store = await import('../src/lib/server/user');
const { setConsent } = await import('../src/lib/server/data-lifecycle');
const consent = await import('../src/routes/api/consent/+server');
const preferences = await import('../src/routes/api/preferences/+server');
const session = await import('../src/routes/api/session/+server');
const device = await import('../src/routes/api/device/+server');

let client: PGlite;

// Minimal RequestEvent stub sufficient for these handlers.
interface EventOpts {
	uid: string;
	user?: unknown;
	cookies?: Record<string, string>;
	body?: unknown;
	url?: string;
	cookieSet?: (name: string, value: string, opts: unknown) => void;
}
function makeEvent(opts: EventOpts) {
	return {
		locals: { uid: opts.uid, user: opts.user },
		request: new Request('http://localhost/', {
			method: 'POST',
			body: typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)
		}),
		url: new URL(opts.url ?? 'http://localhost/'),
		cookies: {
			set: opts.cookieSet ?? (() => {}),
			get: (name: string) => opts.cookies?.[name],
			delete: () => {}
		}
	} as never;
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
});

describe('POST /api/consent', () => {
	it('records analytics consent and stamps the decision', async () => {
		const user = await store.getOrCreateUser(undefined);
		const res = await consent.POST(
			makeEvent({ uid: user.id, body: { functional: true, analytics: true } })
		);
		expect(await res.json()).toEqual({ ok: true, functional: true, analytics: true });

		const saved = await store.getOrCreateUser(user.id);
		expect(saved.consentAnalytics).toBe(true);
		expect(saved.consentUpdatedAt).toBeInstanceOf(Date);
	});

	it('treats functional as essential (defaults true) and analytics as opt-in', async () => {
		const user = await store.getOrCreateUser(undefined);
		const res = await consent.POST(makeEvent({ uid: user.id, body: {} }));
		expect(await res.json()).toEqual({ ok: true, functional: true, analytics: false });
	});
});

describe('POST /api/preferences', () => {
	it('persists dark mode and mirrors it to the theme cookie', async () => {
		const user = await store.getOrCreateUser(undefined);
		let cookieArgs: [string, string] | null = null;
		const res = await preferences.POST(
			makeEvent({
				uid: user.id,
				body: { darkMode: true },
				cookieSet: (name, value) => (cookieArgs = [name, value])
			})
		);
		expect(await res.json()).toEqual({ ok: true });
		expect(cookieArgs).toEqual(['theme', 'dark']);
		expect((await store.getOrCreateUser(user.id)).darkMode).toBe(true);
		const cookieSet = (name: string, value: string) => (cookieArgs = [name, value]);
		await preferences.POST(makeEvent({ uid: user.id, body: { darkMode: false }, cookieSet }));
		expect(cookieArgs).toEqual(['theme', 'light']);
	});

	it('persists locale', async () => {
		const user = await store.getOrCreateUser(undefined);
		await preferences.POST(makeEvent({ uid: user.id, body: { locale: 'nl-NL' } }));
		expect((await store.getOrCreateUser(user.id)).locale).toBe('nl-NL');
	});

	it('persists functional preferences without analytics consent', async () => {
		const user = await store.getOrCreateUser(undefined);
		const res = await preferences.POST(
			makeEvent({
				uid: user.id,
				user,
				body: {
					timezone: 'Europe/Amsterdam',
					reducedMotion: true,
					soundEnabled: false
				}
			})
		);
		expect(await res.json()).toEqual({ ok: true });
		const saved = await store.getOrCreateUser(user.id);
		expect(saved.timezone).toBe('Europe/Amsterdam');
		expect(saved.reducedMotion).toBe(true);
		expect(saved.soundEnabled).toBe(false);
	});
});

describe('GET /api/session', () => {
	it.each([true, false])('reflects undecided consent (known: %s)', async (known) => {
		const user = await store.getOrCreateUser(undefined);
		const event = makeEvent({ uid: user.id, user: known ? user : undefined });
		const res = await session.GET(event);
		expect(await res.json()).toEqual({
			known,
			darkMode: null,
			locale: null,
			timezone: null,
			reducedMotion: false,
			highContrast: false,
			soundEnabled: true,
			onboardingCompleted: false,
			consentDecided: false,
			consentFunctional: false,
			consentAnalytics: false
		});
	});

	it('returns the theme only if the visitor selected one', async () => {
		const user = await store.getOrCreateUser(undefined);
		const themeOf = async (darkMode: boolean, cookies = {}) => {
			const event = makeEvent({ uid: user.id, user: { ...user, darkMode }, cookies });
			return (await (await session.GET(event)).json()).darkMode;
		};
		expect(await themeOf(false)).toBeNull();
		expect(await themeOf(false, { theme: 'light' })).toBe(false);
		expect(await themeOf(true)).toBe(true);
	});

	it('reflects a decided consent state', async () => {
		const user = await store.getOrCreateUser(undefined);
		await setConsent(user.id, { functional: true, analytics: true });
		const refreshed = await store.getOrCreateUser(user.id);
		const res = await session.GET(makeEvent({ uid: user.id, user: refreshed }));
		const body = await res.json();
		expect(body.consentDecided).toBe(true);
		expect(body.consentAnalytics).toBe(true);
	});
});

describe('POST /api/device', () => {
	it('rejects screen capture without analytics consent', async () => {
		const user = await store.getOrCreateUser(undefined);
		const res = await device.POST(
			makeEvent({ uid: user.id, user, body: { screenW: 1920, screenH: 1080 } })
		);
		expect(await res.json()).toEqual({ ok: false, reason: 'no-consent' });
		expect((await store.getOrCreateUser(user.id)).screenW).toBeNull();
	});

	it('stores screen and viewport size with analytics consent', async () => {
		const user = await store.getOrCreateUser(undefined);
		await setConsent(user.id, { functional: true, analytics: true });
		const consented = await store.getOrCreateUser(user.id);
		const res = await device.POST(
			makeEvent({
				uid: user.id,
				user: consented,
				body: { screenW: 1920, screenH: 1080, viewportW: 1280, viewportH: 720 }
			})
		);
		expect(await res.json()).toEqual({ ok: true });
		const saved = await store.getOrCreateUser(user.id);
		expect(saved.screenW).toBe(1920);
		expect(saved.viewportH).toBe(720);
	});

	it('stores device pixel ratio and colour scheme with analytics consent', async () => {
		const user = await store.getOrCreateUser(undefined);
		await setConsent(user.id, { functional: true, analytics: true });
		const consented = await store.getOrCreateUser(user.id);
		const res = await device.POST(
			makeEvent({
				uid: user.id,
				user: consented,
				body: { screenW: 1920, screenH: 1080, dpr: 2, colorScheme: 'dark' }
			})
		);
		expect(await res.json()).toEqual({ ok: true });
		const saved = await store.getOrCreateUser(user.id);
		expect(saved.dpr).toBe(2);
		expect(saved.colorScheme).toBe('dark');
	});

	it('stores hardware and connection signals', async () => {
		const user = await store.getOrCreateUser(undefined);
		await setConsent(user.id, { functional: true, analytics: true });
		const consented = await store.getOrCreateUser(user.id);
		const res = await device.POST(
			makeEvent({
				uid: user.id,
				user: consented,
				body: {
					colorDepth: 24,
					pointerCoarse: true,
					hoverNone: false,
					cpuCores: 8,
					deviceMemory: 8,
					connectionType: 'wifi',
					connectionEffectiveType: '4g',
					connectionDownlink: 10.5
				}
			})
		);
		expect(await res.json()).toEqual({ ok: true });
		const saved = await store.getOrCreateUser(user.id);
		expect(saved.colorDepth).toBe(24);
		expect(saved.pointerCoarse).toBe(true);
		expect(saved.hoverNone).toBe(false);
		expect(saved.cpuCores).toBe(8);
		expect(saved.deviceMemory).toBe(8);
		expect(saved.connectionType).toBe('wifi');
		expect(saved.connectionEffectiveType).toBe('4g');
		expect(saved.connectionDownlink).toBe(10.5);
	});

	it('stores nothing if one signal is not valid', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		await setConsent(id, { functional: true, analytics: true });
		const user = await store.getOrCreateUser(id);
		for (const body of [
			null,
			'not json',
			[],
			{ screenW: 1e12 },
			{ screenW: '100' },
			{ screenW: 100, pointerCoarse: 'yes' },
			{ screenW: 100, colorScheme: 'x'.repeat(100) },
			{ screenW: 100, connectionType: 5 },
			{ screenW: 100, extra: 'x'.repeat(5000) }
		]) {
			expect((await device.POST(makeEvent({ uid: id, user, body }))).status).toBe(400);
		}
		expect((await store.getOrCreateUser(id)).screenW).toBeNull();
		const sparse = { screenW: null, connectionType: null, connectionDownlink: 0 };
		expect((await device.POST(makeEvent({ uid: id, user, body: sparse }))).status).toBe(200);
	});
});

describe('invalid input', () => {
	it.each([
		['preferences', preferences, null],
		['preferences', preferences, 'not json'],
		['preferences', preferences, []],
		['preferences', preferences, {}],
		['preferences', preferences, { other: 1 }],
		['preferences', preferences, { darkMode: true, soundEnabled: 'no' }],
		['preferences', preferences, { darkMode: true, locale: 'xx-XX' }],
		['preferences', preferences, { darkMode: true, timezone: 'Not/AZone' }],
		['preferences', preferences, { darkMode: true, timezone: '' }],
		['preferences', preferences, { darkMode: true, timezone: 'x'.repeat(65) }],
		['preferences', preferences, { darkMode: true, timezone: 5 }],
		['preferences', preferences, { darkMode: true, extra: 'x'.repeat(5000) }],
		['consent', consent, null],
		['consent', consent, 'not json'],
		['consent', consent, { analytics: 'yes' }],
		['consent', consent, { functional: 1, analytics: true }],
		['consent', consent, { analytics: true, extra: 'x'.repeat(5000) }]
	])('of the route %s gets 400 and stores nothing (%#)', async (_name, route, body) => {
		const set = vi.fn();
		const event = makeEvent({ uid: crypto.randomUUID(), body, cookieSet: set });
		expect((await route.POST(event)).status).toBe(400);
		expect((await client.query('SELECT id FROM users')).rows).toEqual([]);
		expect(set).not.toHaveBeenCalled();
	});

	it('of a visitor without a user gets no device data', async () => {
		const event = makeEvent({ uid: crypto.randomUUID(), body: { screenW: 1 } });
		expect(await (await device.POST(event)).json()).toEqual({ ok: false, reason: 'no-consent' });
	});
});

describe('a valid write of a visitor without a user', () => {
	it.each([
		['consent', consent, { analytics: false }],
		['preferences', preferences, { locale: 'nl-NL' }]
	])('of the route %s adds the user and the cookie', async (_name, route, body) => {
		const uid = crypto.randomUUID();
		const set = vi.fn();
		expect((await route.POST(makeEvent({ uid, body, cookieSet: set }))).status).toBe(200);
		expect((await client.query('SELECT id FROM users')).rows).toEqual([{ id: uid }]);
		expect(set).toHaveBeenCalledWith('uid', uid, expect.objectContaining({ httpOnly: true }));
	});
});
