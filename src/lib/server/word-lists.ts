import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { base } from '$app/paths';
import { MAX_WORDLE_LENGTH, MIN_WORDLE_LENGTH, type WordListName } from '$lib/word-lists';
import { getFilteredWords, getSolverWords } from '$lib/words.server';
import { WORD_LIST_VERSIONS } from '../../../scripts/wordlist-sources.js';

type WordListLocale = keyof typeof WORD_LIST_VERSIONS;

interface PublishedWordList {
	/** The upstream version and a hash of the derived list. */
	version: string;
	/** Only the compressed text stays in memory. */
	gzipped: Promise<Uint8Array<ArrayBuffer>>;
}

const compress = promisify(gzip);
const LOCALES = Object.keys(WORD_LIST_VERSIONS) as WordListLocale[];

/** Each builder gives one list. The browser calculates the variants from it. */
const BUILDERS: Record<WordListName, (locale: WordListLocale) => string[]> = {
	solver: (locale) => getSolverWords({ locale, normalizeAccents: false }),
	'wordle-solver': (locale) => {
		const words = getFilteredWords({
			locale,
			maxLength: MAX_WORDLE_LENGTH,
			lowercase: true,
			alphabeticOnly: true
		}).filter((word) => word.replace(/ĳ/g, 'ij').length >= MIN_WORDLE_LENGTH);
		return [...new Set(words)];
	}
};

const published = new Map<string, PublishedWordList>();

/** Calculate and compress a list a maximum of one time for each process. */
function publish(name: WordListName, locale: WordListLocale): PublishedWordList {
	const key = `${name}/${locale}`;
	let list = published.get(key);
	if (!list) {
		const text = BUILDERS[name](locale).join('\n');
		const hash = createHash('sha256').update(text).digest('hex').slice(0, 12);
		list = { version: `${WORD_LIST_VERSIONS[locale]}-${hash}`, gzipped: compress(text) };
		published.set(key, list);
	}
	return list;
}

/** Get the versioned URL of a list for each locale. */
export function getWordListUrls(name: WordListName): Record<string, string> {
	return Object.fromEntries(
		LOCALES.map((locale) => [
			locale,
			`${base}/api/word-lists/${name}/${locale}/${publish(name, locale).version}`
		])
	);
}

/** Get the compressed list, or null if the name, the locale, or the version is unknown. */
export async function findWordList(
	name: string,
	locale: string,
	version: string
): Promise<Uint8Array<ArrayBuffer> | null> {
	if (!Object.hasOwn(BUILDERS, name) || !Object.hasOwn(WORD_LIST_VERSIONS, locale)) return null;
	const list = publish(name as WordListName, locale as WordListLocale);
	return list.version === version ? list.gzipped : null;
}
