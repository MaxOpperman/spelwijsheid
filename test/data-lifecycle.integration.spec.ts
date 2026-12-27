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
const { ANALYTICS_FIELDS, ANALYTICS_RESET, updateAnalytics } =
	await import('../src/lib/server/analytics-fields');
const { captureAnalytics } = await import('../src/lib/server/analytics-capture');
const { DATA_RETENTION_DAYS, INACTIVE_USER_DAYS } = await import('../src/lib/server/session');
const consentRoute = await import('../src/routes/api/consent/+server');
const deviceRoute = await import('../src/routes/api/device/+server');
const userRoute = await import('../src/routes/api/user/+server');
const pinpoint = await import('../src/routes/pinpoint/game-store');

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

function analyticsOf(user: User | undefined) {
	return Object.fromEntries(ANALYTICS_FIELDS.map((field) => [field, user?.[field]]));
}

/** Create a consented visitor that has a value in each analytics field. */
async function createFullVisitor(patch: Partial<User> = {}): Promise<User> {
	const { id } = await store.getOrCreateUser(undefined);
	await lifecycle.setConsent(id, { functional: true, analytics: true });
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

		await lifecycle.setConsent(first.id, { functional: true, analytics: false });

		// Only the unused identity of the second visitor has no member.
		const remaining = await db
			.select()
			.from(identities)
			.where(eq(identities.id, first.identityId!));
		expect(remaining).toHaveLength(1);
	});

	it('does nothing for a visitor that does not exist', async () => {
		const id = '11111111-1111-1111-1111-111111111111';
		await lifecycle.setConsent(id, { functional: true, analytics: false });
		expect(await readUser(id)).toBeUndefined();
	});

	it('stays complete if a capture started before it and ends after it', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		await lifecycle.setConsent(id, { functional: true, analytics: true });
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
		await lifecycle.setConsent(id, { functional: true, analytics: true });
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
		await lifecycle.setConsent(user.id, { functional: true, analytics: false });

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
		await store.setGameState(expired.id, 'wordle', { board: [] });

		expect(await lifecycle.applyRetention(NOW)).toEqual({ expired: 1, inactive: 0, identities: 1 });

		const after = await readUser(expired.id);
		expect(analyticsOf(after)).toEqual(ANALYTICS_RESET);
		expect(after).toMatchObject({ darkMode: true, currentStreak: 3, longestStreak: 5 });
		expect(await store.getGameState(expired.id, 'wordle')).toEqual({ board: [] });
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
		await store.setGameState(withState, 'queens', {});
		const withResult = await createVisitor(old);
		await store.recordGameResult({ userId: withResult, game: 'queens', won: true });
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

describe('DELETE /api/user', () => {
	it('deletes each row of the visitor, the game in memory, and the cookies', async () => {
		const user = await createFullVisitor();
		const other = await createFullVisitor();
		for (const { id } of [user, other]) {
			await store.setGameState(id, 'wordle', {});
			await store.recordGameResult({ userId: id, game: 'wordle', won: true });
		}
		pinpoint.setSession(user.id, {
			word: 'secret',
			clues: [],
			revealed: 1,
			solved: false,
			failed: false,
			previousGuesses: []
		});
		pinpoint.setGenerationState(user.id, 'failed');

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
		expect(pinpoint.getSession(user.id)).toBeNull();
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
