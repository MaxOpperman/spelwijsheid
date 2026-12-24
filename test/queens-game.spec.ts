import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkWin, generatePuzzle, QueensGame } from '../src/routes/queens/game';

/** Replace Math.random with a repeatable generator (mulberry32). */
function seedRandom(seed: number): void {
	let state = seed;
	vi.spyOn(Math, 'random').mockImplementation(() => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	});
}

function expectSolved(size: number): void {
	const { board, solution } = generatePuzzle(size);
	for (const { row, col } of solution) board[row][col].state = 'queen';
	expect(solution).toHaveLength(size);
	expect(checkWin(board, size)).toBe(true);
}

describe('generatePuzzle', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([6, 7, 8, 9, 10, 11, 12])('supplies a solution that wins on a %i-size board', (size) => {
		for (let seed = 0; seed < 5; seed++) {
			seedRandom(seed);
			expectSolved(size);
		}
	});

	// The search runs in the browser and blocks the page. With these seeds, a
	// slow search needs more than 25 seconds. The test timeout is 5 seconds.
	it.each([3, 13])('generates a difficult 12-size board without a long delay (seed %i)', (seed) => {
		seedRandom(seed);
		expectSolved(12);
	});
});

describe('saved board', () => {
	it.each([6, 10, 11, 12])('keeps the regions and the marks of a %i-size board', (size) => {
		const game = new QueensGame(generatePuzzle(size));
		game.toggleCell(0, 0);
		game.toggleCell(size - 1, size - 1);
		game.toggleCell(size - 1, size - 1);

		const loaded = QueensGame.deserialize(game.serialize());

		expect(loaded.puzzle.board).toEqual(game.puzzle.board);
		expect(loaded.moves).toBe(3);
	});
});
