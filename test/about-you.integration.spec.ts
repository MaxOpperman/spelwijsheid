import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { users, type User } from '../src/lib/server/db/schema';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

const { dbProxy, setReal } = createDbProxy();

vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

const store = await import('../src/lib/server/user');
const { load } = await import('../src/routes/about/you/+page.server');

const SHARED_IP = '203.0.113.7';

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

async function createVisitor(patch: Partial<User> = {}): Promise<User> {
	const user = await store.getOrCreateUser(undefined);
	await db
		.update(users)
		.set({ consentAnalytics: true, ip: SHARED_IP, lastActiveAt: new Date(), ...patch })
		.where(eq(users.id, user.id));
	return store.getOrCreateUser(user.id);
}

async function createIdentity(): Promise<string> {
	const { rows } = await client.query<{ id: string }>(
		'INSERT INTO identities DEFAULT VALUES RETURNING id;'
	);
	return rows[0].id;
}

async function loadPage(user: User | undefined) {
	const data = await load({ locals: { user } } as never);
	if (!data) throw new Error('The load function returned no data.');
	return data;
}

describe('/about/you load', () => {
	it('does not send the session identifier of the visitor', async () => {
		const me = await createVisitor({ browser: 'Firefox' });

		const data = await loadPage(me);

		expect(JSON.stringify(data)).not.toContain(me.id);
		expect(data.user).toMatchObject({ browser: 'Firefox', ip: SHARED_IP });
	});

	it('shows a session on the same network without its identifier or IP address', async () => {
		const other = await createVisitor({ os: 'Windows', browser: 'Chrome', deviceType: 'mobile' });
		const me = await createVisitor();

		const data = await loadPage(me);

		expect(data.nearbyDevices).toEqual([
			{ os: 'Windows', browser: 'Chrome', deviceType: 'mobile', lastSeen: other.lastSeen }
		]);
		expect(JSON.stringify(data)).not.toContain(other.id);
	});

	it('shows a matched session without its identifier', async () => {
		const identityId = await createIdentity();
		const other = await createVisitor({ identityId, matchConfidence: 'strong' });
		const me = await createVisitor({ identityId, matchConfidence: 'weak' });

		const data = await loadPage(me);

		expect(data.matchedUsers).toEqual([{ matchConfidence: 'strong' }]);
		expect(data.nearbyDevices).toEqual([]);
		expect(JSON.stringify(data)).not.toContain(other.id);
	});

	it('shows no nearby sessions without analytics consent', async () => {
		await createVisitor();
		const me = await createVisitor({ consentAnalytics: false });

		const data = await loadPage(me);

		expect(data.nearbyDevices).toEqual([]);
	});

	it('shows no data to a visitor without a user', async () => {
		expect(await loadPage(undefined)).toEqual({ user: null, matchedUsers: [], nearbyDevices: [] });
	});

	it('hides an old time zone and locale that cannot format a date', async () => {
		const me = await createVisitor({ timezone: 'Not/AZone', locale: 'x' });
		expect((await loadPage(me)).user).toMatchObject({ timezone: null, locale: null });
		const valid = await createVisitor({ timezone: 'Europe/Amsterdam', locale: 'nl-NL' });
		expect((await loadPage(valid)).user).toMatchObject({
			timezone: 'Europe/Amsterdam',
			locale: 'nl-NL'
		});
	});
});
