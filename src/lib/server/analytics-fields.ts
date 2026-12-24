import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { db } from './db';
import { users, type User } from './db/schema';

/**
 * The only list of analytics fields. Capture, withdrawal, and expiry use it.
 * `test/data-lifecycle.integration.spec.ts` fails if a column of `users` has no
 * classification.
 */
export const ANALYTICS_FIELDS = [
	// Engagement
	'visitCount',
	'lastActiveAt',
	'referrer',
	// Network
	'ip',
	'isp',
	'asn',
	// Location
	'continent',
	'continentCode',
	'euMember',
	'country',
	'region',
	'regionCode',
	'registeredCountry',
	// Browser and device
	'browser',
	'browserVersion',
	'browserFullVersion',
	'os',
	'osVersion',
	'osPlatformVersion',
	'deviceType',
	'deviceVendor',
	'deviceModel',
	'cpuArch',
	'cpuCores',
	'deviceMemory',
	'dpr',
	'colorDepth',
	'colorScheme',
	'languageHeader',
	'screenW',
	'screenH',
	'viewportW',
	'viewportH',
	'pointerCoarse',
	'hoverNone',
	'connectionType',
	'connectionEffectiveType',
	'connectionDownlink',
	// Cross-instance coupling
	'identityId',
	'fingerprintHash',
	'matchConfidence'
] as const satisfies readonly (keyof User)[];

export type AnalyticsPatch = Partial<Pick<User, (typeof ANALYTICS_FIELDS)[number]>>;

const columns = getTableColumns(users);

/** Sets each analytics field to its default value, or to null if it has none. */
export const ANALYTICS_RESET = Object.fromEntries(
	ANALYTICS_FIELDS.map((field) => [field, columns[field].default ?? null])
) as AnalyticsPatch;

/**
 * Selects a user only while the user has analytics consent. Use it in the
 * `where` clause of each analytics write. The database then checks the consent in
 * the same statement, so a late write cannot restore data after withdrawal.
 */
export function withConsent(id: string) {
	return and(eq(users.id, id), eq(users.consentAnalytics, true));
}

/** Store analytics data. Does nothing if the user has no analytics consent. */
export async function updateAnalytics(id: string, patch: AnalyticsPatch): Promise<void> {
	await db.update(users).set(patch).where(withConsent(id));
}

/** Record an active visit of a consented user: bumps the counter and the last-active timestamp. */
export async function recordVisit(id: string): Promise<void> {
	await db
		.update(users)
		.set({ visitCount: sql`${users.visitCount} + 1`, lastActiveAt: new Date() })
		.where(withConsent(id));
}
