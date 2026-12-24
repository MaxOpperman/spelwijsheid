import { describe, expect, it, vi } from 'vitest';
import { capitalizeFirstChar, isCorrectGuess } from '../src/lib/utils';

vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

describe('capitalizeFirstChar', () => {
	it.each([
		['hello', 'Hello'],
		['', ''],
		[null, '']
	])('changes %j to %j', (word, expected) => {
		expect(capitalizeFirstChar(word)).toBe(expected);
	});
});

describe('isCorrectGuess', () => {
	it.each([
		['cat', 'cat', true],
		['car', 'cat', false],
		[' Miror', 'mirror', true],
		['miro', 'mirror', false],
		['elefant', 'elephant', true],
		['elefan', 'elephant', false]
	])('compares the guess %j with the answer %j', (guess, answer, expected) => {
		expect(isCorrectGuess(guess, answer)).toBe(expected);
	});
});

describe('translations', () => {
	it('use English for an unknown locale, and show a key without a text', async () => {
		const { get } = await import('svelte/store');
		const { t } = await import('../src/lib/i18n');
		const { translations } = await import('../src/lib/i18n/translations');
		const { Locale, locale } = await import('../src/lib/stores/locale');

		locale.set('xx-XX' as never);
		expect(get(t)('wordle.howToPlay')).toBe('How to play');
		locale.set(Locale.NL_NL);
		expect(get(t)('wordle.row', { n: 2 })).toBe('Rij 2');
		expect(get(t)('unknown.key')).toBe('unknown.key');

		const { 'wordle.row': _row, ...others } = translations[Locale.NL_NL];
		vi.spyOn(translations, Locale.NL_NL, 'get').mockReturnValue(others);
		locale.set(Locale.EN_US);
		locale.set(Locale.NL_NL);
		expect(get(t)('wordle.row', { n: 2 })).toBe('Row 2');
		vi.restoreAllMocks();
	});

	it('have the same keys in all locales', async () => {
		const { translations } = await import('../src/lib/i18n/translations');
		const [first, ...others] = Object.values(translations).map((dict) => Object.keys(dict).sort());
		for (const keys of others) expect(keys).toEqual(first);
	});
});
