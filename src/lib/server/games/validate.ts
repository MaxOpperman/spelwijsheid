/** Small checks that the state schemas of the games use. */

export type Fields = Record<string, unknown>;

export function isRecord(value: unknown): value is Fields {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A finite number from `min` to `max`. */
export function isNumber(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

/** An integer from `min` to `max`. */
export function isInteger(value: unknown, min = 0, max?: number): value is number {
	return Number.isInteger(value) && isNumber(value, min, max);
}

/** An array of strings that all match the pattern. */
export function isStringArray(value: unknown, pattern: RegExp): value is string[] {
	return (
		Array.isArray(value) && value.every((item) => typeof item === 'string' && pattern.test(item))
	);
}
