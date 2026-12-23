import type { PageServerLoad } from './$types';
import { error } from '@sveltejs/kit';
import { eq, ne, and, or, isNull, gte, desc } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { users, type User } from '$lib/server/db/schema';

export const prerender = false;

/**
 * The fields of the visitor's own record that the page shows. `id` is absent
 * on purpose: it is the value of the `uid` session cookie, so it must never
 * reach the browser outside that `httpOnly` cookie.
 */
const PROFILE_FIELDS = [
	'accuracyRadius',
	'asn',
	'browser',
	'browserFullVersion',
	'browserVersion',
	'city',
	'colorDepth',
	'colorScheme',
	'connectionDownlink',
	'connectionEffectiveType',
	'connectionType',
	'consentAnalytics',
	'consentFunctional',
	'consentUpdatedAt',
	'consentVersion',
	'continent',
	'continentCode',
	'country',
	'cpuArch',
	'cpuCores',
	'createdAt',
	'currentStreak',
	'darkMode',
	'dataRetentionExpiresAt',
	'deletedAt',
	'deviceMemory',
	'deviceModel',
	'deviceType',
	'deviceVendor',
	'dpr',
	'euMember',
	'fingerprintHash',
	'geoTimezone',
	'highContrast',
	'hoverNone',
	'identityId',
	'ip',
	'isp',
	'languageHeader',
	'lastActiveAt',
	'lastSeen',
	'lastStreakDate',
	'latitude',
	'locale',
	'longestStreak',
	'longitude',
	'matchConfidence',
	'onboardingCompleted',
	'os',
	'osPlatformVersion',
	'osVersion',
	'pointerCoarse',
	'postalCode',
	'reducedMotion',
	'referrer',
	'region',
	'regionCode',
	'registeredCountry',
	'screenH',
	'screenW',
	'soundEnabled',
	'subregion',
	'timezone',
	'viewportH',
	'viewportW',
	'visitCount'
] as const satisfies readonly (keyof User)[];

type Profile = Pick<User, (typeof PROFILE_FIELDS)[number]>;

function toProfile(user: User): Profile {
	return Object.fromEntries(PROFILE_FIELDS.map((field) => [field, user[field]])) as Profile;
}

export interface NearbyDevice {
	os: string | null;
	browser: string | null;
	deviceType: string | null;
	lastSeen: Date;
}

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user;

	if (!user) {
		throw error(401, 'Unauthorized');
	}

	// Never select the id of another session: it is that visitor's credential.
	let matchedUsers: { matchConfidence: string | null }[] = [];
	if (user.identityId) {
		matchedUsers = await db
			.select({ matchConfidence: users.matchConfidence })
			.from(users)
			.where(and(eq(users.identityId, user.identityId), ne(users.id, user.id)));
	}

	// Other sessions on the same network — anonymised to device-level info only.
	let nearbyDevices: NearbyDevice[] = [];
	if (user.consentAnalytics && user.ip) {
		const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000);
		nearbyDevices = await db
			.select({
				os: users.os,
				browser: users.browser,
				deviceType: users.deviceType,
				lastSeen: users.lastSeen
			})
			.from(users)
			.where(
				and(
					ne(users.id, user.id),
					eq(users.consentAnalytics, true),
					isNull(users.deletedAt),
					gte(users.lastActiveAt, thirtyDaysAgo),
					// Exclude sessions already merged into the same identity.
					user.identityId
						? or(isNull(users.identityId), ne(users.identityId, user.identityId))
						: undefined,
					eq(users.ip, user.ip)
				)
			)
			.orderBy(desc(users.lastSeen))
			.limit(10);
	}

	return {
		user: toProfile(user),
		matchedUsers,
		nearbyDevices
	};
};
