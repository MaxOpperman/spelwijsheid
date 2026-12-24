import { isLocale } from '$lib/stores/locale';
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
