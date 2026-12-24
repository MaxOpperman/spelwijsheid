import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

vi.mock('$app/paths', () => ({ base: '' }));

const { createQueensController } = await import('../src/routes/queens/controller');

const MOUSE = { detail: 1, preventDefault: () => {} } as MouseEvent;
const KEYBOARD = { detail: 0 } as MouseEvent;

let controller: ReturnType<typeof createQueensController>;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.stubGlobal('fetch', async () => new Response('{}', { status: 500 }));
	controller = createQueensController();
	await controller.startNewGame(6);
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
});
