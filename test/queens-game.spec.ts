import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	checkWin,
	generatePuzzle,
	getRegionColor,
	isQueenInvalid,
	QueensGame,
	type Cell
} from '../src/routes/queens/game';
import { seedRandom } from './helpers/random';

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

it('reports an error if a board size has no solution', () => {
	expect(() => generatePuzzle(3)).toThrow('Failed to generate a valid puzzle');
});

it('gives each region of the largest board a different color', () => {
	const colors = Array.from({ length: 12 }, (_, region) => getRegionColor(region, 12));
	expect(new Set(colors).size).toBe(12);
	expect(colors[1]).toBe('hsl(30, 70%, 70%)');
});

describe('queen rules', () => {
	/** Make a board with a queen at each `q`. Each cell has its own region, except for `shared`. */
	function createBoard(rows: string[], shared: string[] = []): Cell[][] {
		return rows.map((text, row) =>
			Array.from(text, (symbol, col) => ({
				row,
				col,
				state: symbol === 'q' ? 'queen' : 'empty',
				region: shared.includes(`${row},${col}`) ? -1 : row * rows.length + col
			}))
		);
	}

	it.each([
		['one row', ['q..q', '....', '....', '....'], []],
		['one column', ['q...', '....', '....', 'q...'], []],
		['one region', ['q...', '....', '...q', '....'], ['0,0', '2,3']],
		['diagonally adjacent cells', ['....', '.q..', '..q.', '....'], []],
		['diagonally adjacent cells at the edge', ['...q', '..q.', '....', '....'], []]
	])('do not permit two queens in %s', (_name, rows, shared) => {
		const board = createBoard(rows, shared);
		const queens = board.flat().filter(({ state }) => state === 'queen');
		expect(queens).toHaveLength(2);
		for (const { row, col } of queens) expect(isQueenInvalid(board, row, col, 4)).toBe(true);
		expect(checkWin(board, 4)).toBe(false);
	});

	it('permit queens on one diagonal that are not adjacent', () => {
		const board = createBoard(['q...', '....', '..q.', '....']);
		expect(isQueenInvalid(board, 0, 0, 4)).toBe(false);
		expect(isQueenInvalid(board, 2, 2, 4)).toBe(false);
		expect(isQueenInvalid(board, 1, 1, 4)).toBe(false);
		expect(isQueenInvalid([], 0, 0, 0)).toBe(false);
	});

	it('need one queen in each region for a win', () => {
		const rows = ['.q..', '...q', 'q...', '..q.'];
		expect(checkWin(createBoard(rows), 4)).toBe(true);
		expect(checkWin(createBoard([...rows.slice(0, 3), '....']), 4)).toBe(false);
	});
});

describe('QueensGame', () => {
	it('keeps the state of a cell that is not empty when a drag goes across it', () => {
		const game = new QueensGame(generatePuzzle(6));
		game.toggleCell(0, 0);
		game.toggleCell(0, 0);
		game.setCross(0, 0, true);
		expect(game.serialize()).toMatchObject({ moves: 2 });
		expect(game.puzzle.board[0][0].state).toBe('queen');
	});

	it('does nothing at an undo without a move', () => {
		const game = new QueensGame(generatePuzzle(6));
		const before = game.serialize();
		game.undo();
		expect(game.serialize()).toEqual(before);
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
