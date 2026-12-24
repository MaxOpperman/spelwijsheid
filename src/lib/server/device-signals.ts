import { isNumber, isRecord, type Fields } from './games/validate';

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

/** Check the device data. A browser can omit each signal, but it must not send a wrong one. */
export function parseDeviceSignals(value: unknown): Fields | null {
	if (!isRecord(value)) return null;
	const isValid = Object.entries(CHECKS).every(
		([name, check]) => isAbsent(value[name]) || check(value[name])
	);
	return isValid ? value : null;
}
