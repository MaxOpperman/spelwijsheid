import { MAX_DURATION_MS } from '$lib/server/games/results';
import type { StateSchema } from '$lib/server/games/store';
import {
	isInteger,
	isNumber,
	isRecord,
	isStringArray,
	type Fields
} from '$lib/server/games/validate';
import { isUuid } from '$lib/server/uuid';
import { MAX_SIZE, MIN_SIZE, QueensGame, type SavedBoard } from './game';

export interface QueensState extends SavedBoard {
	id: string;
	/** The seconds that the player used before the last pause */
	pausedTime: number;
	/** The seconds that the player used for the full game, or null for an active game */
	completionTime: number | null;
}

/** The database cannot store a longer time. */
const MAX_TIME = MAX_DURATION_MS / 1000;

/** Check a time in seconds that the browser measured. */
export function isGameTime(value: unknown): value is number {
	return isNumber(value, 0, MAX_TIME);
}

/** Check a board: the size, the cells, and one region for each row of the board. */
export function parseBoard(value: unknown): SavedBoard | null {
	if (!isRecord(value)) return null;
	const { size, regions, cells, moves } = value;
	if (!isInteger(size, MIN_SIZE, MAX_SIZE) || !isInteger(moves)) return null;
	if (!isStringArray(cells, new RegExp(`^[0xq]{${size}}$`)) || cells.length !== size) return null;

	const isRegionRow = (row: unknown): row is number[] =>
		Array.isArray(row) && row.length === size && row.every((r) => isInteger(r, 0, size - 1));
	if (!Array.isArray(regions) || regions.length !== size || !regions.every(isRegionRow)) {
		return null;
	}
	if (new Set(regions.flat()).size !== size) return null;

	return { size, regions, cells, moves };
}

/** Check if the player put a cross or a queen on the board. */
export function hasMarks(board: SavedBoard): boolean {
	return board.cells.some((row) => /[xq]/.test(row));
}

/**
 * Check that the board obeys all rules: one queen in each row, column, and
 * region, and no diagonally adjacent queens.
 */
export function isSolved(board: SavedBoard): boolean {
	return QueensGame.deserialize(board).isSolved();
}

/** The regions identify a puzzle, because the browser generates them at random. */
export function isSamePuzzle(a: SavedBoard, b: SavedBoard): boolean {
	return JSON.stringify(a.regions) === JSON.stringify(b.regions);
}

function parse(value: Fields): QueensState | null {
	const board = parseBoard(value);
	const { id, pausedTime, completionTime } = value;
	if (!board || !isUuid(id) || !isGameTime(pausedTime)) return null;
	if (completionTime !== null && !(isGameTime(completionTime) && isSolved(board))) return null;
	return { ...board, id, pausedTime, completionTime };
}

/**
 * The old format is the string `size|cells|regions|start|moves`. Commas separate
 * the rows. A migration put the row with the time values in the same object.
 *
 * Each region is one character in base 36. The first versions used two characters for
 * the regions 10 and 11. Thus, the regions of those boards are ambiguous, and the check
 * of the board rejects them.
 */
function parseOld(value: unknown): QueensState | null {
	const { game, meta } = isRecord(value) ? value : { game: value, meta: null };
	if (typeof game !== 'string') return null;
	const [size, cells, regions, , moves] = game.split('|');
	if (!cells || !regions) return null;

	const board = parseBoard({
		size: Number(size),
		cells: cells.split(','),
		regions: regions.split(',').map((row) => Array.from(row, (region) => parseInt(region, 36))),
		moves: Number(moves)
	});
	if (!board) return null;

	const { pausedTime, lastCompletionTime } = isRecord(meta) ? meta : ({} as Fields);
	const completionTime = isGameTime(lastCompletionTime) ? lastCompletionTime : 0;
	return {
		...board,
		id: crypto.randomUUID(),
		pausedTime: isGameTime(pausedTime) ? pausedTime : 0,
		// The old version recorded the result when the player solved the board.
		completionTime: isSolved(board) ? completionTime : null
	};
}

export const queensSchema: StateSchema<QueensState> = {
	game: 'queens',
	version: 1,
	keys: [''],
	maxBytes: 4 * 1024,
	parse,
	parseOld
};
