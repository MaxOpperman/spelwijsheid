import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import {
	composite,
	contrastRatio,
	parseTokens,
	resolveColor,
	stripComments,
	type Rgba,
	type Tokens
} from './helpers/css-tokens';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const css = readFileSync(join(SRC, 'app.css'), 'utf-8');
const lightTokens = parseTokens(css, ':root');
const themes: Record<string, Tokens> = {
	light: lightTokens,
	dark: new Map([...lightTokens, ...parseTokens(css, ':root.dark')])
};

const PAGE = ['--color-bg-0', '--color-bg-1', '--color-bg-2'];
const SURFACES = [...PAGE, '--color-surface', '--color-surface-alt'];
const NORMAL_TEXT = 4.5;
const LARGE_TEXT = 3;
const NON_TEXT = 3;

/** Each group lists the foregrounds that the app puts on the backgrounds. */
const pairs: { minimum: number; foregrounds: string[]; backgrounds: string[] }[] = [
	{
		minimum: NORMAL_TEXT,
		foregrounds: [
			'--color-text',
			'--color-text-light',
			'--color-text-muted',
			'--color-primary',
			'--color-accent',
			'--color-success',
			'--color-error'
		],
		backgrounds: SURFACES
	},
	{
		minimum: NORMAL_TEXT,
		foregrounds: ['--color-text', '--color-primary-hover'],
		backgrounds: ['--color-primary-light']
	},
	{
		minimum: NORMAL_TEXT,
		foregrounds: ['--color-text'],
		backgrounds: [
			'--color-primary-soft',
			'--color-success-bg',
			'--color-warning-bg',
			'--color-error-bg'
		]
	},
	{ minimum: NORMAL_TEXT, foregrounds: ['--color-error'], backgrounds: ['--color-error-bg'] },
	{
		minimum: NORMAL_TEXT,
		foregrounds: ['--color-on-primary', '--color-surface'],
		backgrounds: ['--color-primary', '--color-primary-hover']
	},
	{
		minimum: NORMAL_TEXT,
		foregrounds: ['--color-surface', '--color-bg-0'],
		backgrounds: ['--color-accent']
	},
	{
		minimum: NORMAL_TEXT,
		foregrounds: ['--color-surface'],
		backgrounds: ['--color-secondary', '--color-text-light', '--color-text']
	},
	{ minimum: NORMAL_TEXT, foregrounds: ['--color-bg-0'], backgrounds: ['--color-primary'] },
	{ minimum: NORMAL_TEXT, foregrounds: ['--color-on-warning'], backgrounds: ['--color-warning'] },
	{ minimum: LARGE_TEXT, foregrounds: ['--color-surface'], backgrounds: ['--color-warning'] },
	{
		minimum: NON_TEXT,
		foregrounds: ['--color-focus'],
		backgrounds: [...SURFACES, '--color-primary-light']
	}
];

describe.each(Object.entries(themes))('%s theme contrast', (_theme, tokens) => {
	const surface = resolveColor(tokens, '--color-surface');
	const background = (name: string): Rgba => composite(resolveColor(tokens, name), surface);

	const cases = pairs.flatMap(({ minimum, foregrounds, backgrounds }) =>
		foregrounds.flatMap((foreground) =>
			backgrounds.map((backgroundName) => ({ foreground, backgroundName, minimum }))
		)
	);

	it.each(cases)(
		'$foreground on $backgroundName is at least $minimum:1',
		({ foreground, backgroundName, minimum }) => {
			const ratio = contrastRatio(resolveColor(tokens, foreground), background(backgroundName));
			expect(ratio).toBeGreaterThanOrEqual(minimum);
		}
	);
});

/**
 * Files that own game or illustration colors. Refer to "Local Colors" in
 * specs/002-global-styling/spec.md before you add a file.
 */
const LOCAL_COLOR_FILES = [
	'lib/components/DarkModeToggle.svelte',
	'routes/about/you/+page.svelte',
	'routes/pinpoint/+page.svelte',
	'routes/pinpoint/how-to-play/+page.svelte',
	'routes/queens/+page.svelte',
	'routes/wordle/+page.svelte',
	'routes/wordle-impossible/+page.svelte'
];

const COLOR_LITERAL =
	/#[\da-f]{3,8}\b|\b(?:rgb|hsl)a?\(|(?<![\w-])(?:white|black|darkred|green|orange)(?![\w-])/i;

const components = readdirSync(SRC, { recursive: true, encoding: 'utf-8' })
	.filter((file) => file.endsWith('.svelte'))
	.map((file) => {
		const source = stripComments(readFileSync(join(SRC, file), 'utf-8'));
		return {
			name: relative(SRC, join(SRC, file)).replaceAll('\\', '/'),
			source,
			style: source.match(/<style>([\s\S]*)<\/style>/)?.[1] ?? ''
		};
	});

describe('component styles', () => {
	it('contain color literals only in the documented local color files', () => {
		const files = components
			.filter(({ source, style }) => COLOR_LITERAL.test(style) || /['"]#[\da-f]{3,8}/i.test(source))
			.map(({ name }) => name);
		expect(files.sort()).toEqual([...LOCAL_COLOR_FILES].sort());
	});

	it('use only tokens that are defined', () => {
		const undefinedTokens = components.flatMap(({ name, source, style }) =>
			[...style.matchAll(/var\((--[\w-]+)/g)]
				.map(([, token]) => token)
				.filter((token) => !lightTokens.has(token) && !source.includes(`${token}:`))
				.map((token) => `${name}: ${token}`)
		);
		expect(undefinedTokens).toEqual([]);
	});

	it('take global stacking order from the layer tokens', () => {
		const fixedLayers = components.flatMap(({ name, style }) =>
			[...style.matchAll(/z-index:\s*(\d+)/g)]
				.filter(([, value]) => Number(value) > 1)
				.map(([declaration]) => `${name}: ${declaration}`)
		);
		expect(fixedLayers).toEqual([]);
	});

	it('do not remove the focus outline', () => {
		const files = components.filter(({ style }) => /outline:\s*(none|0)\b/.test(style));
		expect(files.map(({ name }) => name)).toEqual([]);
	});
});
