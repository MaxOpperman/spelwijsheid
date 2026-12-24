import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const read = (file: string) => readFileSync(join(SRC, file), 'utf-8');
const css = read('lib/styles/icons.css');

describe('local icons', () => {
	it('contain each icon that a component uses', () => {
		const used = readdirSync(SRC, { recursive: true, encoding: 'utf-8' })
			.filter((file) => file.endsWith('.svelte'))
			.flatMap((file) => read(file).match(/(?<![\w-])fa-[a-z][a-z-]*/g) ?? []);

		expect(used.length).toBeGreaterThan(0);
		expect([...new Set(used)].filter((icon) => !css.includes(`.${icon}`))).toEqual([]);
	});

	it('contain the flag of each locale', () => {
		const flags = [...read('lib/stores/locale.ts').matchAll(/countryCode: '(\w+)'/g)];

		expect(flags.length).toBeGreaterThan(0);
		for (const [, code] of flags) {
			expect(css).toContain(`.fi-${code} {`);
			expect(css).toContain(`flags/1x1/${code}.svg`);
		}
	});
});
