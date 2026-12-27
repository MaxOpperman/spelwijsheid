import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { eq, getTableColumns } from 'drizzle-orm';
import { gameResults, gameStates, identities, users, type User } from '../src/lib/server/db/schema';
import { createMigratedDb, migrationsSql } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

const { dbProxy, setReal } = createDbProxy();

vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
vi.mock('$env/dynamic/private', () => ({
	env: { GEOIP_DB_PATH: '/fake/GeoLite2-City.mmdb', FINGERPRINT_SALT: 'test-salt' }
}));
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

// The test controls when the geolocation database opens, and thus delays a capture.
const { openGeoDatabase } = vi.hoisted(() => ({ openGeoDatabase: vi.fn() }));
vi.mock('maxmind', () => ({ default: { open: openGeoDatabase } }));

const store = await import('../src/lib/server/user');
const lifecycle = await import('../src/lib/server/data-lifecycle');
const { setConsent } = await import('../src/lib/server/consent');
const { ANALYTICS_FIELDS, ANALYTICS_RESET, updateAnalytics } =
	await import('../src/lib/server/analytics-fields');
const { captureAnalytics } = await import('../src/lib/server/analytics-capture');
const { DATA_RETENTION_DAYS, INACTIVE_USER_DAYS, PINPOINT_LIFETIME_MS } =
	await import('../src/lib/server/session');
const consentRoute = await import('../src/routes/api/consent/+server');
const deviceRoute = await import('../src/routes/api/device/+server');
const userRoute = await import('../src/routes/api/user/+server');
const pinpoint = await import('../src/routes/pinpoint/generation');

const DAY_MS = 86_400_000;

let client: PGlite;
let db: Awaited<ReturnType<typeof createMigratedDb>>['db'];

beforeAll(async () => {
	({ client, db } = await createMigratedDb());
	setReal(db);
});

afterAll(async () => {
	await client.close();
});

beforeEach(async () => {
	await client.exec('TRUNCATE TABLE users, identities CASCADE;');
});

async function readUser(id: string): Promise<User | undefined> {
	return (await db.select().from(users).where(eq(users.id, id)))[0];
}

async function countIdentities(): Promise<number> {
	return (await db.select().from(identities)).length;
}

async function saveGame(userId: string, game: string, updatedAt = new Date()): Promise<void> {
	await db.insert(gameStates).values({ userId, game, state: {}, updatedAt });
}

async function countGames(userId: string): Promise<number> {
	return db.$count(gameStates, eq(gameStates.userId, userId));
}

function analyticsOf(user: User | undefined) {
	return Object.fromEntries(ANALYTICS_FIELDS.map((field) => [field, user?.[field]]));
}

/** Create a consented visitor that has a value in each analytics field. */
async function createFullVisitor(patch: Partial<User> = {}): Promise<User> {
	const { id } = await store.getOrCreateUser(undefined);
	await setConsent(id, { functional: true, analytics: true });
	const [identity] = await db.insert(identities).values({}).returning();
	const samples = { number: 7, string: 'value', boolean: true, date: new Date() };
	const columns = getTableColumns(users);
	await updateAnalytics(id, {
		...Object.fromEntries(
			ANALYTICS_FIELDS.map((field) => [
				field,
				samples[columns[field].dataType as keyof typeof samples]
			])
		),
		identityId: identity.id
	});
	await db
		.update(users)
		.set({ darkMode: true, currentStreak: 3, longestStreak: 5, ...patch })
		.where(eq(users.id, id));
	return (await readUser(id))!;
}

function requestEvent(uid: string, user?: User, body?: unknown) {
	const deleted: string[] = [];
	const event = {
		locals: { uid, user },
		request: new Request('http://localhost/', {
			method: 'POST',
			headers: {
				'user-agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0',
				'accept-language': 'nl-NL,nl;q=0.9',
				referer: 'http://localhost/wordle',
				'sec-ch-ua-arch': 'x86',
				'sec-ch-ua-platform-version': '6.1',
				'sec-ch-ua-full-version-list': '"Firefox";v="125.0"'
			},
			body: JSON.stringify(body ?? {})
		}),
		getClientAddress: () => '203.0.113.7',
		cookies: { delete: (name: string) => deleted.push(name) }
	};
	return { event: event as never, deleted };
}

describe('analytics field list', () => {
	// Put a new column of `users` here only if the app stores it without consent.
	const FUNCTIONAL_FIELDS = [
		'id',
		'createdAt',
		'lastSeen',
		'darkMode',
		'locale',
		'timezone',
		'reducedMotion',
		'highContrast',
		'soundEnabled',
		'onboardingCompleted',
		'consentFunctional',
		'consentAnalytics',
		'consentUpdatedAt',
		'consentVersion',
		'dataRetentionExpiresAt',
		'currentStreak',
		'longestStreak',
		'lastStreakDate'
	];

	it('classifies each column of the users table one time', () => {
		expect([...ANALYTICS_FIELDS, ...FUNCTIONAL_FIELDS].sort()).toEqual(
			Object.keys(getTableColumns(users)).sort()
		);
	});
});

describe('withdrawal of consent', () => {
	it('deletes each analytics field and keeps the functional data', async () => {
		const user = await createFullVisitor();
		for (const field of ANALYTICS_FIELDS) {
			expect(user[field], field).not.toEqual(ANALYTICS_RESET[field]);
		}

		await consentRoute.POST(requestEvent(user.id, user, { analytics: false }).event);

		const after = await readUser(user.id);
		expect(analyticsOf(after)).toEqual(ANALYTICS_RESET);
		expect(after).toMatchObject({
			visitCount: 0,
			ip: null,
			consentAnalytics: false,
			dataRetentionExpiresAt: null,
			darkMode: true,
			currentStreak: 3,
			longestStreak: 5
		});
		expect(await countIdentities()).toBe(0);
	});

	it('keeps an identity that has a different member', async () => {
		const first = await createFullVisitor();
		await createFullVisitor({ identityId: first.identityId });

		await setConsent(first.id, { functional: true, analytics: false });

		// Only the unused identity of the second visitor has no member.
		const remaining = await db
			.select()
			.from(identities)
			.where(eq(identities.id, first.identityId!));
		expect(remaining).toHaveLength(1);
	});

	it('does nothing for a visitor that does not exist', async () => {
		const id = '11111111-1111-1111-1111-111111111111';
		await setConsent(id, { functional: true, analytics: false });
		expect(await readUser(id)).toBeUndefined();
	});

	it('stays complete if a capture started before it and ends after it', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		await setConsent(id, { functional: true, analytics: true });
		const user = (await readUser(id))!;
		let openDatabase = (_reader: unknown) => {};
		openGeoDatabase.mockReturnValueOnce(new Promise((resolve) => (openDatabase = resolve)));

		const capture = captureAnalytics(requestEvent(id, user).event, id);
		await consentRoute.POST(requestEvent(id, user, { analytics: false }).event);
		openDatabase({ get: () => ({ country: { names: { en: 'Netherlands' } } }) });
		await capture;

		expect(analyticsOf(await readUser(id))).toEqual(ANALYTICS_RESET);
		expect(await countIdentities()).toBe(0);

		// The same capture stores data if the visitor has consent.
		await setConsent(id, { functional: true, analytics: true });
		await captureAnalytics(requestEvent(id, user).event, id);
		expect(await readUser(id)).toMatchObject({
			ip: '203.0.113.7',
			country: 'Netherlands',
			browser: 'Firefox',
			cpuArch: 'x86',
			osPlatformVersion: '6.1',
			browserFullVersion: '"Firefox";v="125.0"',
			languageHeader: 'nl-NL,nl;q=0.9',
			referrer: 'http://localhost/wordle',
			visitCount: 1,
			fingerprintHash: expect.stringMatching(/^[0-9a-f]{64}$/)
		});
	});

	it('keeps the first referrer and language if a request has no such headers', async () => {
		const user = await createFullVisitor();
		const event = {
			request: new Request('http://localhost/'),
			getClientAddress: () => '203.0.113.7'
		};

		await captureAnalytics(event as never, user.id);

		expect(await readUser(user.id)).toMatchObject({
			ip: '203.0.113.7',
			referrer: 'value',
			languageHeader: 'value',
			cpuArch: 'value',
			osPlatformVersion: 'value',
			browserFullVersion: 'value'
		});
	});

	it('ignores device signals of a request that started before it', async () => {
		const user = await createFullVisitor();
		await setConsent(user.id, { functional: true, analytics: false });

		// `user` still has the consent from the start of the request.
		await deviceRoute.POST(requestEvent(user.id, user, { screenW: 1920 }).event);

		expect(analyticsOf(await readUser(user.id))).toEqual(ANALYTICS_RESET);
	});
});

describe('retention task', () => {
	const NOW = new Date('2027-06-01T12:00:00Z');
	const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

	it('deletes only the expired analytics data, and is safe to run again', async () => {
		const expired = await createFullVisitor({ dataRetentionExpiresAt: daysAgo(1), lastSeen: NOW });
		const current = await createFullVisitor({ dataRetentionExpiresAt: daysAgo(-1), lastSeen: NOW });
		await saveGame(expired.id, 'wordle');

		expect(await lifecycle.applyRetention(NOW)).toEqual({ expired: 1, inactive: 0, identities: 1 });

		const after = await readUser(expired.id);
		expect(analyticsOf(after)).toEqual(ANALYTICS_RESET);
		expect(after).toMatchObject({ darkMode: true, currentStreak: 3, longestStreak: 5 });
		expect(await countGames(expired.id)).toBe(1);
		expect(await readUser(current.id)).toEqual(current);

		expect(await lifecycle.applyRetention(NOW)).toEqual({ expired: 0, inactive: 0, identities: 0 });
	});

	it('ends the consent with the data, so the app asks the visitor again', async () => {
		const { id } = await createFullVisitor({ dataRetentionExpiresAt: daysAgo(0), lastSeen: NOW });

		await lifecycle.applyRetention(NOW);

		expect(await readUser(id)).toMatchObject({
			consentAnalytics: false,
			consentUpdatedAt: null,
			consentVersion: null,
			dataRetentionExpiresAt: null
		});
	});

	it('deletes only the inactive users without consent and without game data', async () => {
		const createVisitor = async (lastSeen: Date) => {
			const { id } = await store.getOrCreateUser(undefined);
			await db.update(users).set({ lastSeen }).where(eq(users.id, id));
			return id;
		};
		const old = daysAgo(INACTIVE_USER_DAYS + 1);
		const inactive = await createVisitor(old);
		const active = await createVisitor(daysAgo(INACTIVE_USER_DAYS - 1));
		const withState = await createVisitor(old);
		await saveGame(withState, 'queens');
		const withResult = await createVisitor(old);
		await db.insert(gameResults).values({ userId: withResult, game: 'queens', won: true });
		const consented = await createFullVisitor({
			lastSeen: old,
			dataRetentionExpiresAt: daysAgo(-DATA_RETENTION_DAYS)
		});

		expect((await lifecycle.applyRetention(NOW)).inactive).toBe(1);

		expect(await readUser(inactive)).toBeUndefined();
		for (const id of [active, withState, withResult, consented.id]) {
			expect(await readUser(id)).toBeDefined();
		}
	});
});

describe('retention of Pinpoint games', () => {
	it('deletes the expired games, and then the inactive users that have no other game data', async () => {
		const now = Date.now();
		const createVisitor = async (gameAge: number) => {
			const { id } = await store.getOrCreateUser(undefined);
			const lastSeen = new Date(now - (INACTIVE_USER_DAYS + 1) * DAY_MS);
			await db.update(users).set({ lastSeen }).where(eq(users.id, id));
			await saveGame(id, 'pinpoint', new Date(now - gameAge));
			return id;
		};
		const expired = await createVisitor(PINPOINT_LIFETIME_MS + 1000);
		const active = await createVisitor(PINPOINT_LIFETIME_MS - 1000);
		const alsoWordle = await createVisitor(PINPOINT_LIFETIME_MS + 1000);
		await saveGame(alsoWordle, 'wordle', new Date(now - 90 * DAY_MS));

		expect((await lifecycle.applyRetention(new Date(now))).inactive).toBe(1);

		expect(await readUser(expired)).toBeUndefined();
		expect(await countGames(active)).toBe(1);
		expect(await countGames(alsoWordle)).toBe(1);
	});
});

describe('DELETE /api/user', () => {
	it('deletes each row of the visitor, the data in memory, and the cookies', async () => {
		const user = await createFullVisitor();
		const other = await createFullVisitor();
		for (const { id } of [user, other]) {
			await saveGame(id, 'wordle');
			await saveGame(id, 'pinpoint');
			await db.insert(gameResults).values({ userId: id, game: 'wordle', won: true });
		}
		pinpoint.startGeneration(user.id, () => Promise.reject(new Error('no puzzle')));
		await vi.waitFor(() => expect(pinpoint.getGenerationState(user.id)).toBe('failed'));

		const { event, deleted } = requestEvent(user.id, user);
		const response = await userRoute.DELETE(event);

		expect(await response.json()).toEqual({ ok: true });
		const rows = JSON.stringify([
			await db.select().from(users),
			await db.select().from(identities),
			await db.select().from(gameStates),
			await db.select().from(gameResults)
		]);
		expect(rows).not.toContain(user.id);
		expect(rows).not.toContain(user.identityId);
		expect(rows).toContain(other.id);
		expect(rows).toContain(other.identityId);
		expect(await countGames(other.id)).toBe(2);
		expect(pinpoint.getGenerationState(user.id)).toBeNull();
		expect(deleted.sort()).toEqual([
			'locale',
			'theme',
			'uid',
			'wordle-impossible-length',
			'wordle-length'
		]);
	});

	it('is safe to run again', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		await lifecycle.deleteUser(id);
		await lifecycle.deleteUser(id);
		expect(await readUser(id)).toBeUndefined();
	});
});

describe('migration of saved games', () => {
	it('removes the second copy of the totals, joins the Queens rows, and keeps the results', async () => {
		const old = new PGlite();
		await old.exec(migrationsSql(0, 5));
		const [first, second] = ['01', '02'].map((n) => `bbbbbbbb-0000-4000-8000-0000000000${n}`);
		await old.exec(`
			INSERT INTO users (id) VALUES ('${first}'), ('${second}');
			INSERT INTO game_states (user_id, game, locale, state) VALUES
				('${first}', 'wordle', 'en-US-5', '"3-     -"'),
				('${first}', 'wordle-stats', 'en-US-5', '"{}"'),
				('${first}', 'wordle-impossible-stats', '5', '{}'),
				('${first}', 'wordle-impossible-lastrec', '5', '"1-2"'),
				('${first}', 'queens-leaderboard', '', '[]'),
				('${first}', 'queens', '', '"board"'),
				('${first}', 'queens-meta', '', '{"pausedTime": 4, "lastCompletionTime": null}'),
				('${second}', 'queens', '', '"other"'),
				('${second}', 'pinpoint', '', '{}');
			INSERT INTO game_results (user_id, game, locale, won, duration_ms) VALUES
				('${first}', 'queens', '8', true, 42000),
				('${first}', 'queens', '8', true, 42000);
		`);

		await old.exec(migrationsSql(5));

		const states = await old.query(
			'SELECT user_id, game, state FROM game_states ORDER BY user_id, game;'
		);
		expect(states.rows).toEqual([
			{
				user_id: first,
				game: 'queens',
				state: { game: 'board', meta: { pausedTime: 4, lastCompletionTime: null } }
			},
			{ user_id: first, game: 'wordle', state: '3-     -' },
			{ user_id: second, game: 'pinpoint', state: {} },
			{ user_id: second, game: 'queens', state: 'other' }
		]);
		// Equal results from before the migration stay, and have no guess count.
		const results = await old.query('SELECT won, duration_ms, guess_count FROM game_results;');
		const result = { won: true, duration_ms: 42000, guess_count: null };
		expect(results.rows).toEqual([result, result]);
		await old.close();
	});
});

describe('migration of a database with data', () => {
	const FIRST_NEW_MIGRATION = 3;
	let old: PGlite;

	beforeAll(async () => {
		old = new PGlite();
		await old.exec(migrationsSql(0, FIRST_NEW_MIGRATION));
	});

	afterAll(async () => {
		await old.close();
	});

	it('removes the exact location, the data without consent, and the empty identities', async () => {
		await old.exec(`
			INSERT INTO identities (id) VALUES
				('aaaaaaaa-0000-4000-8000-000000000001'),
				('aaaaaaaa-0000-4000-8000-000000000002');
			INSERT INTO users (id, consent_analytics, consent_version, visit_count, ip, country, city,
				latitude, longitude, current_streak, fingerprint_hash, identity_id) VALUES
				('bbbbbbbb-0000-4000-8000-000000000001', true, '2026-07-01', 4, '203.0.113.7',
					'Netherlands', 'Amsterdam', 52.36, 4.9, 2, 'hash', 'aaaaaaaa-0000-4000-8000-000000000001'),
				('bbbbbbbb-0000-4000-8000-000000000002', false, '2026-07-01', 9, '203.0.113.8',
					'Netherlands', 'Utrecht', 52.09, 5.12, 6, 'hash', NULL);
		`);

		await old.exec(migrationsSql(FIRST_NEW_MIGRATION));

		const { rows } = await old.query<Record<string, unknown>>('SELECT * FROM users ORDER BY id;');
		for (const column of [
			'city',
			'postal_code',
			'latitude',
			'longitude',
			'accuracy_radius',
			'geo_timezone',
			'subregion'
		]) {
			expect(rows[0]).not.toHaveProperty(column);
		}
		expect(rows[0]).toMatchObject({
			consent_analytics: true,
			consent_version: '2026-07-01',
			visit_count: 4,
			ip: '203.0.113.7',
			country: 'Netherlands',
			current_streak: 2,
			fingerprint_hash: null,
			identity_id: 'aaaaaaaa-0000-4000-8000-000000000001'
		});
		expect(rows[1]).toMatchObject({ current_streak: 6, consent_version: '2026-07-01' });
		const columns = getTableColumns(users);
		for (const field of ANALYTICS_FIELDS) {
			expect(rows[1][columns[field].name], field).toBe(ANALYTICS_RESET[field]);
		}
		const remaining = await old.query('SELECT id FROM identities;');
		expect(remaining.rows).toEqual([{ id: 'aaaaaaaa-0000-4000-8000-000000000001' }]);
	});
});
