import { afterEach, describe, expect, it, vi } from 'vitest';
import findWords, { generateRandomChars } from '../src/lib/solver';
import { seedRandom } from './helpers/random';

const LETTERS = [...'aeiouĳnrtsldghkmbpvwzcfj'];
const FALLBACK = ['a', 'e', 'n', 'r', 't', 's'];
const SEEDS = Array.from({ length: 30 }, (_, seed) => seed);

/** Make words of one letter. Each set of letters then has the same number of words. */
const repeatLetters = (count: number) =>
	LETTERS.flatMap((letter) => Array.from({ length: count }, (_, i) => letter.repeat(i + 1)));

/** Make three words for each pair of letters. A larger set of letters then has more words. */
const pairWords = LETTERS.flatMap((a, i) =>
	LETTERS.slice(i + 1)
		.filter((b) => `${a}${b}` !== 'ij')
		.flatMap((b) => [a + b, a + b + b, a + a + b])
);

afterEach(() => {
	vi.restoreAllMocks();
});

describe('generateRandomChars', () => {
	it('selects six to eight different letters, and never the two letters i and j', () => {
		const words = repeatLetters(40);
		for (const seed of SEEDS) {
			seedRandom(seed);
			const letters = generateRandomChars(words);
			expect(letters.length).toBeGreaterThanOrEqual(6);
			expect(letters.length).toBeLessThanOrEqual(8);
			expect(new Set(letters).size).toBe(letters.length);
			expect(letters.includes('i') && letters.includes('j')).toBe(false);
		}
	});

	it('adds letters if a set has too few words', () => {
		const words = [...repeatLetters(3), ...pairWords];
		for (const seed of SEEDS) {
			seedRandom(seed);
			const letters = generateRandomChars(words);
			expect(letters).toHaveLength(10);
			expect(findWords(words, letters, false)).toHaveLength(30);
			expect(letters.includes('i') && letters.includes('j')).toBe(false);
		}
	});

	it.each([
		['few', 10],
		['many', 100]
	])('uses a fixed set if all sets have too %s words', (_name, count) => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		seedRandom(1);
		expect(generateRandomChars(repeatLetters(count))).toEqual(FALLBACK);
		expect(warn).toHaveBeenCalledTimes(1);
	});
});
