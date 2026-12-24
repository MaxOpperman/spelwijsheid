/** Helpers that read the design tokens from real style sheets. */

export type Rgba = [red: number, green: number, blue: number, alpha: number];
export type Tokens = Map<string, string>;

export function stripComments(css: string): string {
	return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Returns the custom properties that the rule with this exact selector declares. */
export function parseTokens(css: string, selector: string): Tokens {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const rule = stripComments(css).match(
		new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm')
	);
	if (!rule) throw new Error(`No rule found for ${selector}`);

	return new Map(
		[...rule[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, name, value]) => [
			name,
			value.trim()
		])
	);
}

/** Resolves a token to a color. It follows `var()` references. */
export function resolveColor(tokens: Tokens, name: string): Rgba {
	const value = tokens.get(name);
	if (!value) throw new Error(`Token ${name} is not defined`);

	const reference = value.match(/^var\((--[\w-]+)\)$/);
	if (reference) return resolveColor(tokens, reference[1]);

	const hex = value.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
	if (hex) return [parseInt(hex[1], 16), parseInt(hex[2], 16), parseInt(hex[3], 16), 1];

	const rgba = value.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
	if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4])];

	throw new Error(`Token ${name} has an unsupported color value: ${value}`);
}

/** Puts a possibly transparent color on top of an opaque color. */
export function composite(top: Rgba, bottom: Rgba): Rgba {
	const channel = (i: 0 | 1 | 2) => top[i] * top[3] + bottom[i] * (1 - top[3]);
	return [channel(0), channel(1), channel(2), 1];
}

function luminance([red, green, blue]: Rgba): number {
	const [r, g, b] = [red, green, blue].map((channel) => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Calculates the WCAG 2 contrast ratio of two opaque colors. */
export function contrastRatio(first: Rgba, second: Rgba): number {
	const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
	return (light + 0.05) / (dark + 0.05);
}
