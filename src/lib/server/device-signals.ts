import { updateAnalytics } from './analytics-fields';
import type { User } from './db/schema';
import { isNumber, isRecord } from './games/validate';
import { coupleInstance } from './identity-matching';

const isAbsent = (value: unknown) => value === undefined || value === null;
const isBoolean = (value: unknown) => typeof value === 'boolean';
const isSize = (value: unknown) => isNumber(value, 0, 100_000);
const oneOf =
	(...values: string[]) =>
	(value: unknown) =>
		typeof value === 'string' && values.includes(value);

/** The permitted values of each signal. The names come from the browser interfaces. */
const CHECKS: Record<string, (value: unknown) => boolean> = {
	screenW: isSize,
	screenH: isSize,
	viewportW: isSize,
	viewportH: isSize,
	dpr: (value) => isNumber(value, 0, 100),
	colorScheme: oneOf('dark', 'light'),
	colorDepth: (value) => isNumber(value, 0, 1000),
	pointerCoarse: isBoolean,
	hoverNone: isBoolean,
	cpuCores: (value) => isNumber(value, 0, 10_000),
	deviceMemory: (value) => isNumber(value, 0, 100_000),
	connectionType: oneOf(
		'bluetooth',
		'cellular',
		'ethernet',
		'mixed',
		'none',
		'other',
		'unknown',
		'wifi',
		'wimax'
	),
	connectionEffectiveType: oneOf('slow-2g', '2g', '3g', '4g'),
	connectionDownlink: (value) => isNumber(value, 0, 1_000_000)
};

type DeviceSignals = Pick<
	User,
	| 'screenW'
	| 'screenH'
	| 'viewportW'
	| 'viewportH'
	| 'dpr'
	| 'colorScheme'
	| 'colorDepth'
	| 'pointerCoarse'
	| 'hoverNone'
	| 'cpuCores'
	| 'deviceMemory'
	| 'connectionType'
	| 'connectionEffectiveType'
	| 'connectionDownlink'
>;

/** Check the device data. A browser can omit each signal, but it must not send a wrong one. */
export function parseDeviceSignals(value: unknown): Partial<DeviceSignals> | null {
	if (!isRecord(value)) return null;
	const isValid = Object.entries(CHECKS).every(
		([name, check]) => isAbsent(value[name]) || check(value[name])
	);
	return isValid ? value : null;
}

/** A browser that hides a number can send zero. */
const toFloat = (value?: number | null) => value || null;
const toInt = (value?: number | null) => (value ? Math.round(value) : null);

/** Store the checked device data. Does nothing without analytics consent. */
export async function updateDeviceSignals(
	id: string,
	signals: Partial<DeviceSignals>
): Promise<void> {
	await updateAnalytics(id, {
		screenW: toInt(signals.screenW),
		screenH: toInt(signals.screenH),
		viewportW: toInt(signals.viewportW),
		viewportH: toInt(signals.viewportH),
		dpr: toFloat(signals.dpr),
		colorScheme: signals.colorScheme ?? null,
		colorDepth: toInt(signals.colorDepth),
		pointerCoarse: signals.pointerCoarse ?? null,
		hoverNone: signals.hoverNone ?? null,
		cpuCores: toInt(signals.cpuCores),
		deviceMemory: toFloat(signals.deviceMemory),
		connectionType: signals.connectionType ?? null,
		connectionEffectiveType: signals.connectionEffectiveType ?? null,
		connectionDownlink: toFloat(signals.connectionDownlink)
	});

	// Screen/DPR/color-scheme sharpen the fingerprint, so re-couple.
	await coupleInstance(id);
}
