import { describe, it, expect } from 'vitest';
import * as wordle from '../src/routes/wordle/stats';
import * as impossible from '../src/routes/wordle-impossible/stats';

const INVALID_STATES: [string, unknown][] = [
	['no state', null],
	['an undefined state', undefined],
	['an empty string', ''],
	['a string that is not JSON', '{not json'],
	['a JSON null', 'null'],
	['a number', 42],
	['an array', []],
	['an empty object', {}]
];

describe('Wordle parseStats', () => {
	const stats: wordle.WordleStats = {
		currentStreak: 1,
		maxStreak: 2,
		gamesPlayed: 4,
		gamesWon: 3,
		guessDistribution: { 1: 0, 2: 0, 3: 1, 4: 2, 5: 0, 6: 0 }
	};

	it('reads an object and a JSON string', () => {
		expect(wordle.parseStats(stats)).toEqual(stats);
		expect(wordle.parseStats(JSON.stringify(stats))).toEqual(stats);
	});

	it.each(INVALID_STATES)('returns the default values for %s', (_name, state) => {
		expect(wordle.parseStats(state)).toEqual(wordle.createDefaultStats());
	});

	it.each(['currentStreak', 'maxStreak', 'gamesPlayed', 'gamesWon', 'guessDistribution'])(
		'returns the default values if %s is not valid',
		(field) => {
			expect(wordle.parseStats({ ...stats, [field]: null })).toEqual(wordle.createDefaultStats());
		}
	);
});

describe('Wordle updateStats', () => {
	it('does not change its input', () => {
		const before = wordle.createDefaultStats();
		const after = wordle.updateStats(before, true, 3);

		expect(after.guessDistribution[3]).toBe(1);
		expect(before).toEqual(wordle.createDefaultStats());
	});
});

describe('Impossible Wordle parseStats', () => {
	const stats: impossible.ImpossibleWordleStats = {
		totalCorrectGuesses: 2,
		bestTime: 1500,
		totalTime: 4000,
		gamesPlayed: 2,
		guessDistribution: { 7: 2 }
	};

	it('reads an object and a JSON string', () => {
		expect(impossible.parseStats(stats)).toEqual(stats);
		expect(impossible.parseStats(JSON.stringify(stats))).toEqual(stats);
	});

	it('accepts statistics without a best time', () => {
		expect(impossible.parseStats({ ...stats, bestTime: null })).toEqual({
			...stats,
			bestTime: null
		});
	});

	it.each([undefined, null, 'text'])(
		'supplies an empty guess distribution for the old value %s',
		(guessDistribution) => {
			expect(impossible.parseStats({ ...stats, guessDistribution })).toEqual({
				...stats,
				guessDistribution: {}
			});
		}
	);

	it.each(INVALID_STATES)('returns the default values for %s', (_name, state) => {
		expect(impossible.parseStats(state)).toEqual(impossible.createDefaultStats());
	});

	it.each(['totalCorrectGuesses', 'bestTime', 'totalTime', 'gamesPlayed'])(
		'returns the default values if %s is not valid',
		(field) => {
			expect(impossible.parseStats({ ...stats, [field]: 'x' })).toEqual(
				impossible.createDefaultStats()
			);
		}
	);
});
