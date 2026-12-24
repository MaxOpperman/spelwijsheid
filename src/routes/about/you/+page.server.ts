import type { PageServerLoad } from './$types';
import { eq, ne, and, or, isNull, gte, desc } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { users, type User } from '$lib/server/db/schema';
import { isTimeZone } from '$lib/server/preferences';
import { isLocale } from '$lib/stores/locale';

export const prerender = false;

/**
 * The fields of the visitor's own record that the page shows. `id` is absent
 * on purpose: it is the value of the `uid` session cookie, so it must never
 * reach the browser outside that `httpOnly` cookie.
 */
const PROFILE_FIELDS = [
	'asn',
	'browser',
	'browserFullVersion',
	'browserVersion',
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
	'deviceMemory',
	'deviceModel',
	'deviceType',
	'deviceVendor',
	'dpr',
	'euMember',
	'fingerprintHash',
	'highContrast',
	'hoverNone',
	'identityId',
	'ip',
	'isp',
	'languageHeader',
	'lastActiveAt',
	'lastSeen',
	'lastStreakDate',
	'locale',
	'longestStreak',
	'matchConfidence',
	'onboardingCompleted',
	'os',
	'osPlatformVersion',
	'osVersion',
	'pointerCoarse',
	'reducedMotion',
	'referrer',
	'region',
	'regionCode',
	'registeredCountry',
	'screenH',
	'screenW',
	'soundEnabled',
	'timezone',
	'viewportH',
	'viewportW',
	'visitCount'
] as const satisfies readonly (keyof User)[];

type Profile = Pick<User, (typeof PROFILE_FIELDS)[number]>;

function toProfile(user: User): Profile {
	const profile = Object.fromEntries(
		PROFILE_FIELDS.map((field) => [field, user[field]])
	) as Profile;
	// An earlier version stored these values without a check, and the page uses them to
	// format dates.
	if (!isLocale(profile.locale)) profile.locale = null;
	if (!isTimeZone(profile.timezone)) profile.timezone = null;
	return profile;
}

export interface NearbyDevice {
	os: string | null;
	browser: string | null;
	deviceType: string | null;
	lastSeen: Date;
}

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user;

	// The app stores no data of this visitor.
	if (!user) return { user: null, matchedUsers: [], nearbyDevices: [] };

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
