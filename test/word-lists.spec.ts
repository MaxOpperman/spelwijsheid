import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import golden from './fixtures/solver-golden.json';
import solve from '../src/lib/solver';
import { parseWordList, removeAccents, selectWordleWords } from '../src/lib/word-lists';
import { findPossibleWords } from '../src/routes/wordle-solver/solve';
import { WORD_LIST_VERSIONS } from '../scripts/wordlist-sources.js';

vi.mock('$app/paths', () => ({ base: '/games' }));
// Count the calculations, and keep the real behavior.
const { calculations } = vi.hoisted(() => ({ calculations: [] as string[] }));
vi.mock('$lib/words.server', async (importOriginal) => {
	const original = await importOriginal<typeof import('../src/lib/words.server')>();
	return {
		...original,
		getSolverWords: (config: { locale: string }) => {
			calculations.push(`solver/${config.locale}`);
			return original.getSolverWords(config);
		},
		getFilteredWords: (config: { locale: string }) => {
			calculations.push(`wordle-solver/${config.locale}`);
			return original.getFilteredWords(config);
		}
	};
});

const { getPermittedWords, getSolverWords, getWordleWords } =
	await vi.importActual<typeof import('../src/lib/words.server')>('../src/lib/words.server');
const { getWordListUrls } = await import('../src/lib/server/word-lists');
const { GET } = await import('../src/routes/api/word-lists/[name]/[locale]/[version]/+server');

const LOCALES = ['nl-NL', 'en-US', 'en-GB'];
const NAMES = ['solver', 'wordle-solver'] as const;

/** Request a list as SvelteKit does, from the URL that the page supplies. */
async function get(url: string, encoding = 'gzip, deflate, br') {
	const [name, locale, version] = url.split('/').slice(-3);
	const request = new Request(`http://localhost${url}`, {
		headers: { 'accept-encoding': encoding }
	});
	return GET({ params: { name, locale, version }, request } as never);
}

const lists = new Map<string, string[]>();
/** Download, decompress, and read a list as the browser does. */
async function download(name: (typeof NAMES)[number], locale: string): Promise<string[]> {
	const key = `${name}/${locale}`;
	if (!lists.has(key)) {
		const response = await get(getWordListUrls(name)[locale]);
		const text = gunzipSync(await response.arrayBuffer()).toString('utf-8');
		lists.set(key, parseWordList(text));
	}
	return lists.get(key)!;
}

const summarize = (words: string[]) => ({
	count: words.length,
	sha256: createHash('sha256').update(words.join('\n')).digest('hex'),
	first: words.slice(0, 8)
});

/** Compare without a large diff, because a diff of 400 000 words stops the test process. */
const sameWords = (a: string[], b: string[]) => a.join('\n') === b.join('\n');

describe('solver results', () => {
	// The fixture contains the results of the code before specification 009.
	it.each(golden.spelwijze)(
		'Spelwijze $locale $chars (lowercase: $lowercase, ignore accents: $ignoreAccents)',
		async ({ locale, chars, lowercase, ignoreAccents, ...expected }) => {
			const words = await download('solver', locale);
			const list = ignoreAccents ? removeAccents(words, locale) : words;
			expect(summarize(solve(list, chars, lowercase))).toEqual(expected);
		}
	);

	it.each(golden.wordle)(
		'Wordle $locale $exact $wrong "$absent" (digraph: $allowIj)',
		async ({ locale, exact, wrong, absent, allowIj, ...expected }) => {
			const words = await download('wordle-solver', locale);
			const list = selectWordleWords(words, exact.length, !allowIj);
			const results = findPossibleWords(list, {
				exactPositions: exact,
				wrongPositions: wrong,
				absentLetters: absent,
				allowIjDigraph: allowIj
			});
			expect(summarize(results)).toEqual(expected);
		}
	);
});

describe('derived lists', () => {
	it.each(LOCALES)('the browser calculates the same lists as the server for %s', async (locale) => {
		const words = await download('solver', locale);
		expect(sameWords(words, getSolverWords({ locale, normalizeAccents: false }))).toBe(true);
		expect(sameWords(removeAccents(words, locale), getSolverWords({ locale }))).toBe(true);

		const wordleWords = await download('wordle-solver', locale);
		for (const exactLength of [4, 5, 6, 7]) {
			for (const splitIjDigraph of [false, true]) {
				const expected = new Set(getWordleWords({ exactLength, splitIjDigraph, locale }));
				const actual = selectWordleWords(wordleWords, exactLength, splitIjDigraph);
				expect(sameWords([...new Set(actual)], [...expected])).toBe(true);
			}
		}
	});

	it('joins a digraph that the removal of an accent makes, and then checks the length', () => {
		expect(removeAccents(['blíjf', 'bíjt', 'Íjzer', 'één'], 'nl-NL')).toEqual(['blĳf', 'Ĳzer']);
		expect(removeAccents(['hijáck'], 'en-US')).toEqual(['hijack']);
	});
});

describe('page data', () => {
	it.each([
		['spelwijze', 'solver'],
		['spelwijze-solver', 'solver'],
		['wordle-solver', 'wordle-solver']
	] as const)('of /%s contains only the URLs of the list', async (route, name) => {
		const { load } = await import(`../src/routes/${route}/+page.server.ts`);
		expect(await load()).toEqual({ wordListUrls: getWordListUrls(name) });
	});
});

describe('word list requests', () => {
	it('calculate each list one time', async () => {
		for (let i = 0; i < 2; i += 1) {
			for (const name of NAMES) {
				for (const url of Object.values(getWordListUrls(name))) await get(url);
			}
		}
		const expected = NAMES.flatMap((name) => LOCALES.map((locale) => `${name}/${locale}`));
		expect(calculations.toSorted()).toEqual(expected.toSorted());
	});

	it('supply a compressed list that a browser can keep', async () => {
		const url = getWordListUrls('solver')['nl-NL'];
		expect(url).toMatch(
			new RegExp(`^/games/api/word-lists/solver/nl-NL/${WORD_LIST_VERSIONS['nl-NL']}-[0-9a-f]{12}$`)
		);

		const response = await get(url);
		const { byteLength } = await response.arrayBuffer();
		expect(response.status).toBe(200);
		expect(Object.fromEntries(response.headers)).toMatchObject({
			'cache-control': 'public, max-age=31536000, immutable',
			'content-encoding': 'gzip',
			'content-length': String(byteLength),
			'content-type': 'text/plain; charset=utf-8',
			vary: 'Accept-Encoding'
		});
		expect(byteLength).toBeLessThan(1.5e6);
	});

	it('supply text to a client without gzip', async () => {
		const url = getWordListUrls('wordle-solver')['en-US'];
		const compressed = await get(url);
		const plain = await get(url, 'identity');
		expect(plain.headers.has('content-encoding')).toBe(false);
		expect(plain.headers.get('etag')).not.toBe(compressed.headers.get('etag'));
		const text = gunzipSync(await compressed.arrayBuffer()).toString('utf-8');
		expect((await plain.text()) === text).toBe(true);
	});

	it.each([
		['version', (url: string) => `${url}0`],
		['upstream version', (url: string) => url.replace(/[^/]+$/, WORD_LIST_VERSIONS['en-US'])],
		['locale', (url: string) => url.replace('en-US', 'fr-FR')],
		['inherited property as the locale', (url: string) => url.replace('en-US', 'toString')],
		['name', (url: string) => url.replace('wordle-solver', 'answers')]
	])('reject an unknown %s, and do not permit a cache', async (_part, change) => {
		const response = await get(change(getWordListUrls('wordle-solver')['en-US']));
		expect(response.status).toBe(404);
		expect(response.headers.get('cache-control')).toBe('no-store');
	});
});

describe('the version', () => {
	afterEach(() => {
		vi.doUnmock('$lib/words.server');
		vi.resetModules();
	});

	it('changes when the calculation gives a different list from the same dictionary', async () => {
		async function versionFor(words: string[]) {
			vi.resetModules();
			vi.doMock('$lib/words.server', () => ({
				getSolverWords: () => words,
				getFilteredWords: () => words
			}));
			const module = await import('../src/lib/server/word-lists');
			return module.getWordListUrls('solver')['nl-NL'].split('/').at(-1)!.split('-');
		}
		const [upstream, content] = await versionFor(['abdĳ']);
		expect(await versionFor(['abdĳ'])).toEqual([upstream, content]);
		const [sameUpstream, otherContent] = await versionFor(['abdij']);
		expect(sameUpstream).toBe(upstream);
		expect(otherContent).not.toBe(content);
	});
});

describe('getPermittedWords', () => {
	it('keeps one set for each locale and length', () => {
		for (const locale of LOCALES) {
			for (const exactLength of [4, 5, 6, 7]) {
				const words = getWordleWords({ exactLength, locale });
				const permitted = getPermittedWords(words);
				expect(permitted.size).toBe(new Set(words).size);
				expect(getPermittedWords(getWordleWords({ exactLength, locale }))).toBe(permitted);
			}
		}
	});

	it('uses the same set for Wordle and Impossible Wordle in English', () => {
		const wordle = getWordleWords({ exactLength: 5, locale: 'en-US' });
		const impossible = getWordleWords({ exactLength: 5, splitIjDigraph: true });
		expect(getPermittedWords(impossible)).toBe(getPermittedWords(wordle));
	});
});
