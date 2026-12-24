import type { Cookies } from '@sveltejs/kit';
import { isLocale, Locale, LOCALES } from '$lib/stores/locale';

export type WordLength = 4 | 5 | 6 | 7;

export const WORD_LENGTHS = [4, 5, 6, 7] as const satisfies readonly WordLength[];

/** Get the locale from the user, or else from the cookie. A client can change the cookie. */
export function getLocale(cookies: Cookies, saved?: string | null): Locale {
	const cookie = cookies.get('locale');
	return [saved, cookie].find(isLocale) ?? Locale.EN_US;
}

/** Check a word length from a form. */
export function parseWordLength(value: unknown): WordLength | null {
	return WORD_LENGTHS.find((length) => String(length) === value) ?? null;
}

export function getWordLength(
	cookies: Cookies,
	cookieName: string,
	fallback: WordLength = 5
): WordLength {
	const rawLength = Number.parseInt(cookies.get(cookieName) ?? String(fallback), 10);
	return WORD_LENGTHS.includes(rawLength as WordLength) ? (rawLength as WordLength) : fallback;
}

export function getWordGameKey(locale: string, wordLength: WordLength): string {
	return `${locale}-${wordLength}`;
}

/** The keys of all Wordle variants. */
export const WORD_GAME_KEYS = LOCALES.flatMap(({ value }) =>
	WORD_LENGTHS.map((length) => getWordGameKey(value, length))
);
