import { existsSync, readdirSync } from 'fs';
import { dirname } from 'path';
import { describe, expect, it, vi } from 'vitest';

// SvelteKit reads these options from the route modules. This test also shows the
// options of a new page.
vi.mock('$app/environment', () => ({ browser: false, dev: false, building: true }));
vi.mock('$app/paths', () => ({ base: '' }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$lib/server/db', () => ({ db: {} }));
vi.mock('$lib/words.server.ts', () => ({
	getWordleWords: () => [],
	getPermittedWords: () => new Set()
}));

interface PageOptions {
	prerender?: boolean;
	csr?: boolean;
	ssr?: boolean;
}

const FILES = ['+layout.ts', '+page.ts', '+page.server.ts'];
const pages = readdirSync('src/routes', { recursive: true, encoding: 'utf-8' })
	.filter((file) => file.endsWith('+page.svelte'))
	.map(dirname)
	.sort();

/** Combine the options of the root layout and of the page, as SvelteKit does. */
async function readOptions(page: string): Promise<PageOptions> {
	const options: PageOptions = {};
	for (const path of [FILES[0], ...FILES.slice(1).map((file) => `${page}/${file}`)]) {
		if (!existsSync(`src/routes/${path}`)) continue;
		const { prerender, csr, ssr } = await import(/* @vite-ignore */ `../src/routes/${path}`);
		for (const [name, value] of Object.entries({ prerender, csr, ssr })) {
			if (value !== undefined) options[name as keyof PageOptions] = value;
		}
	}
	return options;
}

describe('page options', () => {
	it('prerender only the pages without data of the visitor', async () => {
		const prerendered = [];
		for (const page of pages) {
			if ((await readOptions(page)).prerender) prerendered.push(page);
		}
		expect(prerendered).toEqual([
			'.',
			'about',
			'pinpoint/how-to-play',
			'queens',
			'queens/how-to-play',
			'spelwijze-solver/how-to-play',
			'spelwijze/how-to-play',
			'wordle-impossible/how-to-play',
			'wordle/how-to-play'
		]);
	});

	it('keep the client scripts, because the header and the consent banner need them', async () => {
		for (const page of pages) {
			expect((await readOptions(page)).csr, page).not.toBe(false);
		}
	});
});
