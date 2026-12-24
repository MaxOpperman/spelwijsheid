import type { User } from './db/schema';

/** Relative weights for each similarity signal. */
const SIGNAL_WEIGHTS = {
	// OS / browser — stable, highly identifying
	os: 10,
	browser: 9,
	deviceType: 7,
	deviceModel: 6,
	deviceVendor: 5,
	// Hardware — stable, device-specific
	cpuArch: 8,
	cpuCores: 8,
	deviceMemory: 7,
	screenW: 5,
	screenH: 4,
	dpr: 5,
	colorDepth: 4,
	pointerCoarse: 5,
	hoverNone: 4,
	// User context — stable
	timezone: 8,
	languageHeader: 6,
	colorScheme: 4,
	// Network — variable but informative
	ip: 8
} as const;

/**
 * Additive time-proximity bonus. Sessions active at nearly the same time are
 * more likely to belong to the same person (different devices, recent reset).
 */
function timeProximityBonus(a: Date | string | null, b: Date | string | null): number {
	if (!a || !b) return 0;
	const deltaMinutes = Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 60_000;
	if (deltaMinutes <= 30) return 0.08;
	if (deltaMinutes <= 120) return 0.04;
	if (deltaMinutes <= 480) return 0.01;
	return 0;
}

/**
 * Weighted similarity score [0, 1] between two user records.
 * Signals null on either side are skipped so missing data never penalises.
 */
export function scoreSimilarity(me: User, other: User): number {
	let matched = 0;
	let total = 0;

	function sig<T>(weight: number, a: T | null | undefined, b: T | null | undefined): void {
		if (a == null || b == null) return;
		total += weight;
		if (a === b) matched += weight;
	}

	sig(SIGNAL_WEIGHTS.os, me.os, other.os);
	sig(SIGNAL_WEIGHTS.browser, me.browser, other.browser);
	sig(SIGNAL_WEIGHTS.deviceType, me.deviceType, other.deviceType);
	sig(SIGNAL_WEIGHTS.deviceModel, me.deviceModel, other.deviceModel);
	sig(SIGNAL_WEIGHTS.deviceVendor, me.deviceVendor, other.deviceVendor);
	sig(SIGNAL_WEIGHTS.cpuArch, me.cpuArch, other.cpuArch);
	sig(SIGNAL_WEIGHTS.cpuCores, me.cpuCores, other.cpuCores);
	sig(SIGNAL_WEIGHTS.deviceMemory, me.deviceMemory, other.deviceMemory);
	sig(SIGNAL_WEIGHTS.screenW, me.screenW, other.screenW);
	sig(SIGNAL_WEIGHTS.screenH, me.screenH, other.screenH);
	sig(SIGNAL_WEIGHTS.dpr, me.dpr, other.dpr);
	sig(SIGNAL_WEIGHTS.colorDepth, me.colorDepth, other.colorDepth);
	sig(SIGNAL_WEIGHTS.pointerCoarse, me.pointerCoarse, other.pointerCoarse);
	sig(SIGNAL_WEIGHTS.hoverNone, me.hoverNone, other.hoverNone);
	sig(SIGNAL_WEIGHTS.timezone, me.timezone, other.timezone);
	sig(SIGNAL_WEIGHTS.colorScheme, me.colorScheme, other.colorScheme);
	sig(SIGNAL_WEIGHTS.ip, me.ip, other.ip);

	// Language: compare only the primary locale tag (case-insensitive).
	const myLang = (me.languageHeader ?? '').split(',')[0]?.trim().toLowerCase();
	const otherLang = (other.languageHeader ?? '').split(',')[0]?.trim().toLowerCase();
	if (myLang && otherLang) {
		total += SIGNAL_WEIGHTS.languageHeader;
		if (myLang === otherLang) matched += SIGNAL_WEIGHTS.languageHeader;
	}

	if (total === 0) return 0;

	return Math.min(1, matched / total + timeProximityBonus(me.lastActiveAt, other.lastActiveAt));
}
