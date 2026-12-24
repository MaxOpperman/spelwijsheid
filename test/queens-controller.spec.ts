import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import {
	generatePuzzle,
	isQueenInvalid,
	QueensGame,
	type SavedBoard
} from '../src/routes/queens/game';
import { addResult, formatTime, getStats, type SizeTimes } from '../src/routes/queens/stats';

vi.mock('$app/paths', () => ({ base: '' }));

const { createQueensController } = await import('../src/routes/queens/controller');

type Controller = ReturnType<typeof createQueensController>;
type SentBody = { type: string; game: SavedBoard; time?: number; pausedTime?: number };

const MOUSE = { detail: 1, preventDefault: () => {} } as MouseEvent;
const KEYBOARD = { detail: 0 } as MouseEvent;
const NO_GAME = { game: null, pausedTime: 0, completionTime: null, sizes: [] };

let sent: SentBody[];
let serverState: object | null;
let controller: Controller;

beforeEach(async () => {
	vi.useFakeTimers();
	sent = [];
	serverState = NO_GAME;
	vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
		if (init) sent.push(JSON.parse(String(init.body)));
		return new Response(JSON.stringify(serverState), { status: serverState ? 200 : 500 });
	});
	controller = createQueensController();
	await controller.load();
	// Select a small size, because the generation of a large board is slow.
	await controller.startNewGame(6);
	await vi.advanceTimersByTimeAsync(0);
	sent = [];
});

afterEach(() => {
	controller.dispose();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const cell = (row: number, col: number) => get(controller.board)[row][col].state;

/** Click one cell. The browser sends `mousedown`, `mouseup`, and `click`. */
function clickCell(row: number, col: number) {
	controller.handleCellMouseDown(row, col, MOUSE);
	controller.handleMouseUp();
	controller.handleCellClick(row, col, MOUSE);
}

/** Find a solution of the current puzzle. */
function solve(target: Controller) {
	const { regions } = get(target.game)!.serialize();
	const size = regions.length;
	const search = (cols: number[]): number[] | null => {
		const row = cols.length;
		if (row === size) return cols;
		for (let col = 0; col < size; col += 1) {
			if (cols.includes(col) || Math.abs(cols[row - 1] - col) === 1) continue;
			if (cols.some((c, r) => regions[r][c] === regions[row][col])) continue;
			const result = search([...cols, col]);
			if (result) return result;
		}
		return null;
	};
	return search([])!;
}

describe('Queens mouse and keyboard', () => {
	it('changes a cell one step with each mouse click', () => {
		const states = [1, 2, 3, 4].map(() => {
			clickCell(0, 0);
			return cell(0, 0);
		});
		expect(states).toEqual(['cross', 'queen', 'empty', 'cross']);
	});

	it('changes a cell one step with the keyboard, also after a drag', () => {
		controller.handleCellMouseDown(0, 0, MOUSE);
		controller.handleCellMouseEnter(0, 1);
		controller.handleMouseUp();
		controller.handleCellMouseEnter(0, 2);
		expect([cell(0, 0), cell(0, 1), cell(0, 2)]).toEqual(['cross', 'cross', 'empty']);

		controller.handleCellClick(0, 0, KEYBOARD);
		expect(cell(0, 0)).toBe('queen');
	});

	it('undoes one click or one drag at a time', () => {
		clickCell(0, 0);
		clickCell(1, 1);
		controller.handleCellMouseDown(2, 0, MOUSE);
		controller.handleCellMouseEnter(2, 1);
		controller.handleCellMouseEnter(1, 1);
		controller.handleMouseUp();

		controller.handleUndo();
		expect([cell(0, 0), cell(1, 1), cell(2, 0), cell(2, 1)]).toEqual([
			'cross',
			'cross',
			'empty',
			'empty'
		]);
		controller.handleUndo();
		expect([cell(0, 0), cell(1, 1)]).toEqual(['cross', 'empty']);
		controller.handleUndo();
		expect(cell(0, 0)).toBe('empty');
	});

	it('clears the board, and marks queens that break a rule', () => {
		for (const col of [0, 1]) {
			controller.handleCellClick(0, col, KEYBOARD);
			controller.handleCellClick(0, col, KEYBOARD);
		}
		expect(isQueenInvalid(get(controller.board), 0, 0, 6)).toBe(true);
		controller.handleClear();
		expect(cell(0, 0)).toBe('empty');
		expect(isQueenInvalid(get(controller.board), 0, 0, 6)).toBe(false);
	});
});

describe('Queens requests', () => {
	it('saves the last board after a short delay', () => {
		clickCell(0, 0);
		clickCell(0, 0);
		expect(sent).toEqual([]);
		vi.advanceTimersByTime(500);
		expect(sent).toMatchObject([{ type: 'save' }]);
		expect(sent[0].game.cells[0][0]).toBe('q');
	});

	it('saves the board and the time when the player leaves the page', () => {
		clickCell(0, 0);
		vi.advanceTimersByTime(200);
		controller.dispose();
		expect(sent).toMatchObject([{ type: 'save', pausedTime: 0.2 }]);
		vi.advanceTimersByTime(1000);
		expect(sent).toHaveLength(1);
	});

	it('completes the game one time, and then ignores all input', async () => {
		vi.advanceTimersByTime(3000);
		solve(controller).forEach((col, row) => {
			clickCell(row, col);
			clickCell(row, col);
		});
		expect(get(controller.won)).toBe(true);
		expect(get(controller.elapsedTime)).toBe(3);
		expect(get(controller.stats)).toMatchObject({ gamesWon: 1, fastestTime: 3, averageTime: 3 });

		const board = get(controller.board);
		clickCell(0, 0);
		controller.handleCellMouseEnter(0, 1);
		controller.handleUndo();
		controller.handleClear();
		expect(get(controller.board)).toEqual(board);
		controller.dispose();
		await vi.advanceTimersByTimeAsync(1000);
		// The server must know the game before the completion.
		expect(sent).toMatchObject([{ type: 'save' }, { type: 'complete', time: 3 }]);
	});

	it('sends no second save if the last save is complete before the last queen', async () => {
		const [last, ...others] = solve(controller).map((col, row) => [row, col]);
		for (const [row, col] of others) {
			clickCell(row, col);
			clickCell(row, col);
		}
		controller.handleCellClick(last[0], last[1], KEYBOARD);
		await vi.advanceTimersByTimeAsync(500);
		controller.handleCellClick(last[0], last[1], KEYBOARD);
		await vi.advanceTimersByTimeAsync(1000);
		expect(sent.map(({ type }) => type)).toEqual(['save', 'complete']);
	});

	it('ignores input before a game is available', () => {
		const empty = createQueensController();
		empty.handleCellMouseDown(0, 0, MOUSE);
		empty.handleCellClick(0, 0, MOUSE);
		empty.handleUndo();
		empty.handleClear();
		empty.dispose();
		vi.advanceTimersByTime(1000);
		expect(sent).toEqual([]);
	});

	it('sends a request again after the write limit, and keeps the order', async () => {
		let limited = 2;
		const bodies: string[] = [];
		vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
			bodies.push(JSON.parse(String(init.body)).game.cells[0][0]);
			const headers: HeadersInit = limited === 2 ? { 'retry-after': '3' } : {};
			return limited-- > 0 ? new Response('', { status: 429, headers }) : new Response('{}');
		});
		clickCell(0, 0);
		await vi.advanceTimersByTimeAsync(500);
		clickCell(0, 0);
		await vi.advanceTimersByTimeAsync(2000);
		expect(bodies).toEqual(['x']);
		await vi.advanceTimersByTimeAsync(2000);
		expect(bodies).toEqual(['x', 'x', 'x', 'q']);

		// The app stops after three attempts.
		limited = Infinity;
		clickCell(0, 0);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(bodies).toHaveLength(7);
		expect(bodies.slice(4)).toEqual(['0', '0', '0']);
	});

	it('continues after a request that failed', async () => {
		vi.stubGlobal('fetch', async () => Promise.reject(new Error('offline')));
		clickCell(0, 0);
		await vi.advanceTimersByTimeAsync(500);
		const saved = vi.fn(async () => new Response('{}'));
		vi.stubGlobal('fetch', saved);
		clickCell(0, 0);
		await vi.advanceTimersByTimeAsync(500);
		expect(saved).toHaveBeenCalledTimes(1);
	});
});

describe('Queens load', () => {
	async function loadState(state: object | null) {
		serverState = state;
		sent = [];
		const loaded = createQueensController();
		await loaded.load();
		return loaded;
	}

	it('continues a saved game with its time', async () => {
		const game = new QueensGame(generatePuzzle(6));
		game.toggleCell(0, 0);
		const loaded = await loadState({ ...NO_GAME, game: game.serialize(), pausedTime: 10 });
		expect(get(loaded.game)!.serialize()).toEqual(game.serialize());
		vi.advanceTimersByTime(1000);
		expect(get(loaded.elapsedTime)).toBe(11);
		expect(sent).toEqual([]);
		loaded.dispose();
	});

	it('shows a completed game with its time and the statistics', async () => {
		const puzzle = generatePuzzle(6);
		for (const { row, col } of puzzle.solution) puzzle.board[row][col].state = 'queen';
		const sizes = [{ size: 6, count: 2, totalTime: 30, fastestTime: 12 }];
		const saved = { ...NO_GAME, game: new QueensGame(puzzle).serialize(), sizes };
		const loaded = await loadState({ ...saved, completionTime: 12 });
		expect(get(loaded.won)).toBe(true);
		expect(get(loaded.elapsedTime)).toBe(12);
		expect(get(loaded.stats)).toMatchObject({ gamesWon: 2, averageTime: 15 });

		const withoutTime = await loadState(saved);
		expect(get(withoutTime.elapsedTime)).toBe(0);
	});
});

describe('Queens load without a usable game', () => {
	it.each([
		['the server fails', null],
		['the saved game is not readable', { ...NO_GAME, game: {} }]
	])('starts a new game if %s', async (_name, state) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		serverState = state;
		sent = [];
		const loaded = createQueensController();
		await loaded.load();
		expect(get(loaded.game)).not.toBeNull();
		expect(sent).toMatchObject([{ type: 'new' }]);
		loaded.dispose();
	});
});

describe('Queens statistics', () => {
	it.each([
		[5.25, '5.3s'],
		[65, '1m 5.0s']
	])('shows the time %f as %s', (seconds, text) => {
		expect(formatTime(seconds)).toBe(text);
	});

	it('has zero values without results', () => {
		expect(getStats([])).toEqual({
			gamesWon: 0,
			fastestTime: 0,
			averageTime: 0,
			sizeTimes: {}
		});
	});

	it('adds each result to its size', () => {
		const sizes = [
			[6, 10],
			[7, 40],
			[6, 4]
		].reduce((all, [size, time]) => addResult(all, size, time), [] as SizeTimes[]);
		expect(getStats(sizes)).toEqual({
			gamesWon: 3,
			fastestTime: 4,
			averageTime: 18,
			sizeTimes: {
				6: { size: 6, count: 2, totalTime: 14, fastestTime: 4 },
				7: { size: 7, count: 1, totalTime: 40, fastestTime: 40 }
			}
		});
	});
});
