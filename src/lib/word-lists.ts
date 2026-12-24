/** The lists that the app publishes for the browser. */
export type WordListName = 'solver' | 'wordle-solver';

/** The minimum word length in the Spelwijze solver and game. The ĳ digraph is one character. */
export const MIN_SOLVER_LENGTH = 4;

/** The word lengths in the Wordle solver. */
export const MIN_WORDLE_LENGTH = 4;
export const MAX_WORDLE_LENGTH = 7;

/**
 * Return true when the locale uses English (and therefore has no ij digraph).
 * When no locale is provided, the default word list is English (en-US), so also returns true.
 */
export function isEnglishLocale(locale?: string): boolean {
	return !locale || locale.startsWith('en');
}

/**
 * Normalize accented characters to their base ASCII equivalents.
 * For example: ü → u, é → e, ñ → n, etc.
 */
export function normalizeAccentedCharacters(text: string): string {
	return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Write each ij digraph as one character. */
export function joinIjDigraph(text: string): string {
	return text.replace(/ij/g, 'ĳ').replace(/I[Jj]/g, 'Ĳ');
}

/** Read the text format of a published list: one word on each line. */
export function parseWordList(text: string): string[] {
	return text.split('\n');
}

/**
 * Calculate the solver list without accents from the published list with accents.
 * The word order does not change, because the solver results use this order.
 */
export function removeAccents(words: string[], locale: string): string[] {
	const english = isEnglishLocale(locale);
	return words
		.map((word) => {
			const normalized = normalizeAccentedCharacters(word);
			// The removal of an accent can make a new digraph: "íj" becomes "ij".
			return english ? normalized : joinIjDigraph(normalized);
		})
		.filter((word) => word.length >= MIN_SOLVER_LENGTH);
}

/** Select the Wordle solver words of one length from the published list. */
export function selectWordleWords(words: string[], length: number, splitIj: boolean): string[] {
	const candidates = splitIj ? words.map((word) => word.replace(/ĳ/g, 'ij')) : words;
	return candidates.filter((word) => word.length === length);
}
