import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { identities, users, type Identity, type User } from '../src/lib/server/db/schema';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

// A stable proxy is installed in place of the real `./db` module. It forwards
// every property access to the PGlite-backed Drizzle instance created in
// beforeAll. Using a proxy keeps the imported `db` binding identity constant
// while letting us wire up the real client asynchronously.
const { dbProxy, setReal } = createDbProxy();

vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
// analytics.ts (pulled in transitively) imports the SvelteKit `$env` virtual
// module, which has no resolver in the plain node test environment.
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

// Import the module under test *after* the mock is registered.
const store = await import('../src/lib/server/user');
const { setConsent } = await import('../src/lib/server/consent');
const { coupleInstance } = await import('../src/lib/server/identity-matching');
const { getEffectivePreferences, updatePreferences } =
	await import('../src/lib/server/preferences');
const { recordVisit, updateAnalytics } = await import('../src/lib/server/analytics-fields');

const { LAST_SEEN_INTERVAL_MS } = await import('../src/lib/server/session');

let client: PGlite;
let db: Awaited<ReturnType<typeof createMigratedDb>>['db'];

beforeAll(async () => {
	({ client, db } = await createMigratedDb());
	setReal(db);
});

/** Write a row directly, without the consent check. */
async function patchUser(id: string, patch: Partial<User>): Promise<void> {
	await db.update(users).set(patch).where(eq(users.id, id));
}

afterAll(async () => {
	await client.close();
});

beforeEach(async () => {
	// Reset all data between tests (cascades to game_states / game_results).
	await client.exec('TRUNCATE TABLE users, identities CASCADE;');
});

describe('getOrCreateUser', () => {
	it('creates a user with a generated id when none is given', async () => {
		const user = await store.getOrCreateUser(undefined);
		expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
		expect(user.darkMode).toBe(false);
		expect(user.consentFunctional).toBe(false);
		expect(user.consentAnalytics).toBe(false);
	});

	it('creates a user with the provided id', async () => {
		const id = '11111111-1111-1111-1111-111111111111';
		const user = await store.getOrCreateUser(id);
		expect(user.id).toBe(id);
	});

	it('returns the existing user on a second call with the same id', async () => {
		const first = await store.getOrCreateUser(undefined);
		const second = await store.getOrCreateUser(first.id);
		expect(second.id).toBe(first.id);
		expect(second.createdAt.getTime()).toBe(first.createdAt.getTime());
	});

	it('creates one user for two simultaneous requests with the same new id', async () => {
		const id = '22222222-2222-2222-2222-222222222222';
		const both = await Promise.all([store.getOrCreateUser(id), store.getOrCreateUser(id)]);
		expect(both.map((user) => user.id)).toEqual([id, id]);
		expect(both[0]).toEqual(both[1]);
		expect(await db.select().from(users)).toHaveLength(1);
	});

	it('treats a malformed (non-UUID) id as missing and generates a fresh one', async () => {
		const user = await store.getOrCreateUser("not-a-uuid'; DROP TABLE users; --");
		expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
	});
});

describe('user preferences', () => {
	it('persists dark mode', async () => {
		const user = await store.getOrCreateUser(undefined);
		await updatePreferences(user.id, { darkMode: true });
		const again = await store.getOrCreateUser(user.id);
		expect(again.darkMode).toBe(true);
	});

	it('persists locale', async () => {
		const user = await store.getOrCreateUser(undefined);
		await updatePreferences(user.id, { locale: 'nl-NL' });
		const again = await store.getOrCreateUser(user.id);
		expect(again.locale).toBe('nl-NL');
	});

	it('persists consent and stamps consentUpdatedAt', async () => {
		const user = await store.getOrCreateUser(undefined);
		expect(user.consentUpdatedAt).toBeNull();
		await setConsent(user.id, { functional: true, analytics: true });
		const again = await store.getOrCreateUser(user.id);
		expect(again.consentFunctional).toBe(true);
		expect(again.consentAnalytics).toBe(true);
		expect(again.consentUpdatedAt).toBeInstanceOf(Date);
	});

	it('stores analytics fields with consent', async () => {
		const user = await store.getOrCreateUser(undefined);
		await setConsent(user.id, { functional: true, analytics: true });
		await updateAnalytics(user.id, {
			ip: '203.0.113.7',
			country: 'Netherlands',
			browser: 'Firefox',
			os: 'Windows',
			screenW: 1920,
			screenH: 1080
		});
		const again = await store.getOrCreateUser(user.id);
		expect(again.country).toBe('Netherlands');
		expect(again.browser).toBe('Firefox');
		expect(again.screenW).toBe(1920);
	});

	it('advances lastSeen one time in each interval', async () => {
		const { id } = await store.getOrCreateUser(undefined);
		const start = Date.now();
		const seenAfter = async (user: User, ms: number) => {
			await store.touchLastSeen(user, new Date(start + ms));
			return (await store.findUser(id))!;
		};
		await patchUser(id, { lastSeen: new Date(start) });
		const user = (await store.findUser(id))!;

		expect((await seenAfter(user, LAST_SEEN_INTERVAL_MS - 1)).lastSeen).toEqual(new Date(start));
		const next = await seenAfter(user, LAST_SEEN_INTERVAL_MS);
		expect(next.lastSeen).toEqual(new Date(start + LAST_SEEN_INTERVAL_MS));

		// A simultaneous request loaded the user before the first write.
		expect((await seenAfter(user, LAST_SEEN_INTERVAL_MS + 5)).lastSeen).toEqual(next.lastSeen);
	});
});

describe('functional preferences', () => {
	it('has sensible defaults for a fresh user', async () => {
		const user = await store.getOrCreateUser(undefined);
		expect(user.timezone).toBeNull();
		expect(user.reducedMotion).toBe(false);
		expect(user.highContrast).toBe(false);
		expect(user.soundEnabled).toBe(true);
		expect(user.onboardingCompleted).toBe(false);
	});

	it('persists functional preferences', async () => {
		const user = await store.getOrCreateUser(undefined);
		await updatePreferences(user.id, {
			timezone: 'Europe/Amsterdam',
			reducedMotion: true,
			highContrast: true,
			soundEnabled: false,
			onboardingCompleted: true
		});
		const again = await store.getOrCreateUser(user.id);
		expect(again.timezone).toBe('Europe/Amsterdam');
		expect(again.reducedMotion).toBe(true);
		expect(again.highContrast).toBe(true);
		expect(again.soundEnabled).toBe(false);
		expect(again.onboardingCompleted).toBe(true);
	});

	it('ignores an empty preferences patch', async () => {
		const user = await store.getOrCreateUser(undefined);
		await updatePreferences(user.id, {});
		const again = await store.getOrCreateUser(user.id);
		expect(again.soundEnabled).toBe(true);
	});
});

describe('engagement tracking', () => {
	it('increments the visit count and stamps lastActiveAt', async () => {
		const user = await store.getOrCreateUser(undefined);
		expect(user.visitCount).toBe(0);
		expect(user.lastActiveAt).toBeNull();
		await setConsent(user.id, { functional: true, analytics: true });
		await recordVisit(user.id);
		await recordVisit(user.id);
		const again = await store.getOrCreateUser(user.id);
		expect(again.visitCount).toBe(2);
		expect(again.lastActiveAt).toBeInstanceOf(Date);
	});

	it('does not record a visit without consent', async () => {
		const user = await store.getOrCreateUser(undefined);
		await recordVisit(user.id);
		const again = await store.getOrCreateUser(user.id);
		expect(again.visitCount).toBe(0);
		expect(again.lastActiveAt).toBeNull();
	});
});

describe('consent compliance', () => {
	it('stamps the consent version and a retention window when analytics is granted', async () => {
		const user = await store.getOrCreateUser(undefined);
		await setConsent(user.id, { functional: true, analytics: true });
		const again = await store.getOrCreateUser(user.id);
		expect(again.consentVersion).toBeTruthy();
		expect(again.dataRetentionExpiresAt).toBeInstanceOf(Date);
		expect(again.dataRetentionExpiresAt!.getTime()).toBeGreaterThan(Date.now());
	});

	it('clears the retention window when analytics is declined', async () => {
		const user = await store.getOrCreateUser(undefined);
		await setConsent(user.id, { functional: true, analytics: false });
		const again = await store.getOrCreateUser(user.id);
		expect(again.consentVersion).toBeTruthy();
		expect(again.dataRetentionExpiresAt).toBeNull();
	});
});

describe('cross-instance coupling', () => {
	const DESKTOP = {
		os: 'Windows',
		osVersion: '10',
		browser: 'Chrome',
		browserVersion: '120',
		deviceType: 'mobile',
		screenW: 1920,
		screenH: 1080,
		timezone: 'Europe/Amsterdam',
		ip: '203.0.113.7'
	};

	/** Create a consented instance with the given signals and couple it. */
	async function makeInstance(signals: Partial<User> = {}) {
		const u = await store.getOrCreateUser(undefined);
		await setConsent(u.id, { functional: true, analytics: true });
		await patchUser(u.id, { ...DESKTOP, ...signals });
		await coupleInstance(u.id);
		return u.id;
	}

	it('couples two instances with an identical fingerprint (strong) and shares preferences', async () => {
		const aId = await makeInstance();
		await updatePreferences(aId, { darkMode: true });

		const bId = await makeInstance();

		const a = await store.getOrCreateUser(aId);
		const b = await store.getOrCreateUser(bId);
		expect(b.identityId).toBe(a.identityId);
		expect(b.matchConfidence).toBe('strong');
		// B adopts the identity's shared dark-mode preference.
		expect(b.darkMode).toBe(true);
	});

	it('keeps instances with different fingerprints separate', async () => {
		const aId = await makeInstance();
		const bId = await makeInstance({
			os: 'Mac OS',
			browser: 'Safari',
			screenW: 1440,
			screenH: 900
		});

		const a = await store.getOrCreateUser(aId);
		const b = await store.getOrCreateUser(bId);
		expect(a.identityId).not.toBeNull();
		expect(b.identityId).not.toBeNull();
		expect(b.identityId).not.toBe(a.identityId);
		expect(b.matchConfidence).toBeNull();
	});

	it('weak-matches same IP + device without propagating preferences', async () => {
		const aId = await makeInstance();
		await updatePreferences(aId, { darkMode: true });

		// Same IP / OS / browser / device type, but a different screen -> different
		// fingerprint, so this can only be a weak match.
		const bId = await makeInstance({ screenW: 1366, screenH: 768 });

		const a = await store.getOrCreateUser(aId);
		const b = await store.getOrCreateUser(bId);
		expect(b.identityId).toBe(a.identityId);
		expect(b.matchConfidence).toBe('weak');
		// Weak matches must NOT inherit shared preferences.
		expect(b.darkMode).toBe(false);
	});

	it('does not couple instances without analytics consent', async () => {
		const u = await store.getOrCreateUser(undefined);
		await patchUser(u.id, DESKTOP);
		await coupleInstance(u.id);
		const after = await store.getOrCreateUser(u.id);
		expect(after.identityId).toBeNull();
		expect(after.matchConfidence).toBeNull();
		expect(after.fingerprintHash).toBeNull();
	});

	async function countIdentities(): Promise<number> {
		const { rows } = await client.query<{ n: number }>(
			'SELECT count(*)::int AS n FROM identities;'
		);
		return rows[0].n;
	}

	it('gives the match an identity if it has none', async () => {
		const aId = await makeInstance();
		await patchUser(aId, { identityId: null, matchConfidence: null });

		const bId = await makeInstance();

		const a = await store.getOrCreateUser(aId);
		const b = await store.getOrCreateUser(bId);
		expect(a.identityId).not.toBeNull();
		expect(b.identityId).toBe(a.identityId);
		expect(a.matchConfidence).toBe('strong');
	});

	it('selects the match with the highest score', async () => {
		const strongId = await makeInstance();
		// This instance is more recent, so the app examines it first.
		const weakId = await makeInstance({ os: 'Linux', browser: 'Firefox', deviceType: 'tablet' });
		await patchUser(strongId, { lastActiveAt: new Date(Date.now() - 86_400_000) });
		await patchUser(weakId, { lastActiveAt: new Date() });

		const meId = await makeInstance();

		const me = await store.getOrCreateUser(meId);
		expect(me.identityId).toBe((await store.getOrCreateUser(strongId)).identityId);
		expect(me.matchConfidence).toBe('strong');
	});

	it('keeps the identity and the confidence if a later capture has no match', async () => {
		const aId = await makeInstance();
		const bId = await makeInstance();
		const before = await store.getOrCreateUser(bId);
		await patchUser(aId, { fingerprintHash: null, ip: null });

		await coupleInstance(bId);

		const after = await store.getOrCreateUser(bId);
		expect(after.identityId).toBe(before.identityId);
		expect(after.matchConfidence).toBe('strong');
	});

	it('deletes the old identity when its only member moves to a match', async () => {
		const aId = await makeInstance({ ip: '198.51.100.1' });
		const bId = await makeInstance({ os: 'Linux', browser: 'Firefox', ip: '198.51.100.2' });
		expect(await countIdentities()).toBe(2);
		await patchUser(bId, DESKTOP);

		await coupleInstance(bId);

		const b = await store.getOrCreateUser(bId);
		expect(b.identityId).toBe((await store.getOrCreateUser(aId)).identityId);
		expect(await countIdentities()).toBe(1);
	});

	/** Do an action immediately before the transaction that links the instances. */
	function beforeLink(action: () => Promise<void>): void {
		setReal(
			new Proxy(db, {
				get(target, prop) {
					const value = Reflect.get(target, prop);
					if (typeof value !== 'function') return value;
					if (prop !== 'transaction') return value.bind(target);
					return async (...args: unknown[]) => {
						setReal(db);
						await action();
						return value.apply(target, args);
					};
				}
			})
		);
	}

	it('does not link an instance that withdraws consent during the capture', async () => {
		const aId = await makeInstance();
		const bId = await makeInstance();
		beforeLink(() => setConsent(bId, { functional: true, analytics: false }));

		await coupleInstance(bId);

		const b = await store.getOrCreateUser(bId);
		expect(b.identityId).toBeNull();
		expect(b.fingerprintHash).toBeNull();
		expect((await store.getOrCreateUser(aId)).identityId).not.toBeNull();
	});

	it('does not link an instance to a match that withdraws consent during the capture', async () => {
		const aId = await makeInstance();
		await patchUser(aId, { identityId: null });
		const bId = await makeInstance({ ip: '198.51.100.9', os: 'Linux', browser: 'Firefox' });
		const ownIdentity = (await store.getOrCreateUser(bId)).identityId;
		await patchUser(bId, DESKTOP);
		beforeLink(() => setConsent(aId, { functional: true, analytics: false }));

		await coupleInstance(bId);

		const b = await store.getOrCreateUser(bId);
		expect(b.identityId).toBe(ownIdentity);
		expect(b.matchConfidence).toBeNull();
		expect((await store.getOrCreateUser(aId)).identityId).toBeNull();
	});

	it('does not store a fingerprint if consent ends after the app reads the signals', async () => {
		const id = await makeInstance();
		await patchUser(id, { fingerprintHash: null });
		const withdraw = () => setConsent(id, { functional: true, analytics: false });
		setReal(
			new Proxy(db, {
				get(target, prop) {
					const value = Reflect.get(target, prop);
					if (typeof value !== 'function') return value;
					if (prop !== 'update') return value.bind(target);
					// The first update is the fingerprint. Delay it until after the withdrawal.
					return (table: typeof users) => ({
						set: (patch: Partial<User>) => ({
							where: (condition: never) => ({
								returning: async () => {
									setReal(db);
									await withdraw();
									return target.update(table).set(patch).where(condition).returning();
								}
							})
						})
					});
				}
			})
		);

		await coupleInstance(id);

		const after = await store.getOrCreateUser(id);
		expect(after.fingerprintHash).toBeNull();
		expect(after.identityId).toBeNull();
	});

	const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
	const HARDWARE = { cpuCores: 8, cpuArch: 'x86', languageHeader: 'nl-NL,nl;q=0.9' };

	// The two addresses are different, so the score is below the limit without the bonus.
	it.each([
		{ minutes: 10, signals: {}, confidence: 'strong' },
		{ minutes: 60, signals: {}, confidence: 'weak' },
		{ minutes: 60, signals: { cpuCores: 8 }, confidence: 'strong' },
		{ minutes: 300, signals: { cpuCores: 8 }, confidence: 'weak' },
		{ minutes: 300, signals: HARDWARE, confidence: 'strong' },
		{ minutes: 600, signals: HARDWARE, confidence: 'weak' }
	])('gives a $confidence match after $minutes minutes (%#)', async (example) => {
		const { minutes, signals, confidence } = example;
		const aId = await makeInstance({ ...signals, ip: '198.51.100.1' });
		await patchUser(aId, { lastActiveAt: minutesAgo(minutes) });
		const bId = await makeInstance({ ...signals, lastActiveAt: minutesAgo(0) });
		expect((await store.getOrCreateUser(bId)).matchConfidence).toBe(confidence);
	});

	it.each([
		['nl-nl;q=1', 'weak'],
		['NL-nl,en;q=0.5', 'strong'],
		['en-US,nl-NL', 'weak'],
		['', 'strong']
	])('compares only the first language: %j', async (languageHeader, confidence) => {
		await makeInstance({ languageHeader: 'nl-NL,nl;q=0.9' });
		const id = await makeInstance({ languageHeader });
		expect((await store.getOrCreateUser(id)).matchConfidence).toBe(confidence);
	});

	it('does not match an instance without signals', async () => {
		const empty = Object.fromEntries(Object.keys(DESKTOP).map((name) => [name, null]));
		await makeInstance(empty);
		const id = await makeInstance(empty);
		const user = await store.getOrCreateUser(id);
		expect(user).toMatchObject({ fingerprintHash: null, matchConfidence: null });
		expect(await countIdentities()).toBe(2);
	});

	describe('shared preferences', () => {
		const SHARED = {
			darkMode: true,
			locale: 'nl-NL',
			reducedMotion: true,
			highContrast: true,
			soundEnabled: false
		};
		const OWN = {
			darkMode: false,
			locale: 'en-GB',
			reducedMotion: false,
			highContrast: false,
			soundEnabled: true
		};

		/** Make a strong match, and then change the shared preferences. */
		async function matchWith(shared: Partial<Identity>): Promise<User> {
			await makeInstance();
			const id = await makeInstance();
			await patchUser(id, OWN);
			const { identityId } = await store.getOrCreateUser(id);
			await db.update(identities).set(shared).where(eq(identities.id, identityId!));
			return store.getOrCreateUser(id);
		}

		const NONE = Object.fromEntries(Object.keys(SHARED).map((name) => [name, null]));

		it('replace the own preferences of a strong match', async () => {
			const user = await matchWith({ ...SHARED, prefsUpdatedAt: new Date() });
			expect(await getEffectivePreferences(user)).toEqual(SHARED);
			await coupleInstance(user.id);
			expect(await store.getOrCreateUser(user.id)).toMatchObject(SHARED);
		});

		it('do not replace a preference if they have no value for it', async () => {
			const user = await matchWith({ ...NONE, prefsUpdatedAt: new Date() });
			expect(await getEffectivePreferences(user)).toEqual(OWN);
			await coupleInstance(user.id);
			expect(await store.getOrCreateUser(user.id)).toMatchObject(OWN);
		});

		it('come from the first instance that has a strong match', async () => {
			const user = await matchWith({ ...NONE, prefsUpdatedAt: null });
			expect(await getEffectivePreferences(user)).toEqual(OWN);
			await coupleInstance(user.id);
			const [identity] = await db.select().from(identities);
			expect(identity).toMatchObject({ ...OWN, prefsUpdatedAt: expect.any(Date) });
		});

		it('do not apply to a weak match or after the end of the identity', async () => {
			const user = await matchWith({ ...SHARED, prefsUpdatedAt: new Date() });
			const weak = { ...user, matchConfidence: 'weak' };
			expect(await getEffectivePreferences(weak)).toEqual(OWN);
			expect(await getEffectivePreferences({ ...user, identityId: null })).toEqual(OWN);
			await db.delete(identities);
			expect(await getEffectivePreferences(user)).toEqual(OWN);
		});

		it('get each change of a member', async () => {
			const user = await matchWith({ ...NONE, prefsUpdatedAt: null });
			await updatePreferences(user.id, { ...SHARED, timezone: 'Europe/Paris' });
			const [identity] = await db.select().from(identities);
			expect(identity).toMatchObject({ ...SHARED, prefsUpdatedAt: expect.any(Date) });
		});

		it('do not change if a member changes only its time zone', async () => {
			const user = await matchWith({ ...NONE, prefsUpdatedAt: null });
			await updatePreferences(user.id, { timezone: 'Europe/Paris' });
			const [identity] = await db.select().from(identities);
			expect(identity).toMatchObject({ ...NONE, prefsUpdatedAt: null });
		});
	});

	it('unlinks an instance when analytics consent is withdrawn', async () => {
		const aId = await makeInstance();
		const bId = await makeInstance();
		expect((await store.getOrCreateUser(bId)).identityId).not.toBeNull();

		await setConsent(bId, { functional: true, analytics: false });
		const b = await store.getOrCreateUser(bId);
		expect(b.identityId).toBeNull();
		expect(b.fingerprintHash).toBeNull();
		expect(b.matchConfidence).toBeNull();

		// The other instance is untouched.
		expect((await store.getOrCreateUser(aId)).identityId).not.toBeNull();
	});
});
