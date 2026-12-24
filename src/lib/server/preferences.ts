import { eq, inArray } from 'drizzle-orm';
import { isLocale } from '$lib/stores/locale';
import { withConsent } from './analytics-fields';
import { db } from './db';
import { identities, users, type User } from './db/schema';
import { isRecord } from './games/validate';

export interface PreferencePatch {
	darkMode?: boolean;
	locale?: string;
	timezone?: string;
	reducedMotion?: boolean;
	highContrast?: boolean;
	soundEnabled?: boolean;
	onboardingCompleted?: boolean;
}

/** Check that this server can use the time zone to format a date. */
export function isTimeZone(value: unknown): value is string {
	if (typeof value !== 'string' || value.length === 0 || value.length > 64) return false;
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: value });
		return true;
	} catch {
		return false;
	}
}

const isBoolean = (value: unknown) => typeof value === 'boolean';

const CHECKS: Record<keyof PreferencePatch, (value: unknown) => boolean> = {
	darkMode: isBoolean,
	locale: isLocale,
	timezone: isTimeZone,
	reducedMotion: isBoolean,
	highContrast: isBoolean,
	soundEnabled: isBoolean,
	onboardingCompleted: isBoolean
};

/** Check a change of the preferences. The result is null without a valid preference. */
export function parsePreferences(value: unknown): PreferencePatch | null {
	if (!isRecord(value)) return null;
	const fields = Object.entries(CHECKS).filter(([name]) => value[name] !== undefined);
	if (fields.length === 0 || !fields.every(([name, check]) => check(value[name]))) return null;
	return Object.fromEntries(fields.map(([name]) => [name, value[name]]));
}

/** The preferences that the instances of one identity share. */
type SharedPreferences = Pick<
	User,
	'darkMode' | 'locale' | 'reducedMotion' | 'highContrast' | 'soundEnabled'
>;

/** Store a change of the preferences. The identity of the user, if any, gets the shared ones. */
export async function updatePreferences(id: string, patch: PreferencePatch): Promise<void> {
	if (Object.keys(patch).length === 0) return;
	await db.update(users).set(patch).where(eq(users.id, id));

	const { timezone: _timezone, onboardingCompleted: _onboardingCompleted, ...shared } = patch;
	if (Object.keys(shared).length === 0) return;
	const ownIdentity = db.select({ id: users.identityId }).from(users).where(withConsent(id));
	await db
		.update(identities)
		.set({ ...shared, prefsUpdatedAt: new Date() })
		.where(inArray(identities.id, ownIdentity));
}

/**
 * Seed an identity's canonical preferences from the user if it has none yet,
 * otherwise apply the identity's shared preferences to the user.
 */
export async function applyIdentityPreferences(
	tx: Pick<typeof db, 'select' | 'update'>,
	user: User,
	identityId: string
): Promise<void> {
	const [idn] = await tx.select().from(identities).where(eq(identities.id, identityId));

	if (idn.prefsUpdatedAt == null) {
		await tx
			.update(identities)
			.set({
				darkMode: user.darkMode,
				locale: user.locale,
				reducedMotion: user.reducedMotion,
				highContrast: user.highContrast,
				soundEnabled: user.soundEnabled,
				prefsUpdatedAt: new Date()
			})
			.where(eq(identities.id, identityId));
		return;
	}

	const patch: Partial<SharedPreferences> = {};
	if (idn.darkMode != null) patch.darkMode = idn.darkMode;
	if (idn.locale != null) patch.locale = idn.locale;
	if (idn.reducedMotion != null) patch.reducedMotion = idn.reducedMotion;
	if (idn.highContrast != null) patch.highContrast = idn.highContrast;
	if (idn.soundEnabled != null) patch.soundEnabled = idn.soundEnabled;
	if (Object.keys(patch).length > 0) {
		await tx.update(users).set(patch).where(withConsent(user.id));
	}
}

/** Preferences for a user, merging the identity's shared prefs on a strong match. */
export async function getEffectivePreferences(user: User): Promise<SharedPreferences> {
	const base: SharedPreferences = {
		darkMode: user.darkMode,
		locale: user.locale,
		reducedMotion: user.reducedMotion,
		highContrast: user.highContrast,
		soundEnabled: user.soundEnabled
	};
	if (user.matchConfidence !== 'strong' || !user.identityId) return base;
	const rows = await db
		.select()
		.from(identities)
		.where(eq(identities.id, user.identityId))
		.limit(1);
	if (rows.length === 0 || rows[0].prefsUpdatedAt == null) return base;
	const idn = rows[0];
	return {
		darkMode: idn.darkMode ?? base.darkMode,
		locale: idn.locale ?? base.locale,
		reducedMotion: idn.reducedMotion ?? base.reducedMotion,
		highContrast: idn.highContrast ?? base.highContrast,
		soundEnabled: idn.soundEnabled ?? base.soundEnabled
	};
}
