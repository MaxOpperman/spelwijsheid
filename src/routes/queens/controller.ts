import { base } from '$app/paths';
import { derived, get, writable } from 'svelte/store';
import { generatePuzzle, MAX_SIZE, MIN_SIZE, QueensGame, type Cell, type SavedBoard } from './game';
import { addResult, getStats, type SizeTimes } from './stats';

interface QueensLoadState {
	game: SavedBoard | null;
	pausedTime: number;
	completionTime: number | null;
	sizes: SizeTimes[];
}

const API_URL = `${base}/api/games/queens`;

/** The number of times that the app sends a request above the write limit. */
const MAX_ATTEMPTS = 3;

export function createQueensController() {
	const game = writable<QueensGame | null>(null);
	const board = writable<Cell[][]>([]);
	const won = writable(false);
	const elapsedTime = writable(0);
	const isDragging = writable(false);
	const pausedTime = writable(0);
	const sizeTimes = writable<SizeTimes[]>([]);
	const stats = derived(sizeTimes, (sizes) => getStats(sizes));

	/** The current mouse press put a cross in the cell below the mouse. */
	let pressMadeCross = false;
	/** The current mouse press or drag already changed the board. */
	let pressChangedBoard = false;

	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	/** The last request that is not complete. */
	let lastRequest: Promise<void> | undefined;
	let intervalTimer: ReturnType<typeof setInterval> | undefined;

	function syncGameState(currentGame: QueensGame | null): void {
		game.set(currentGame);
		board.set(currentGame?.puzzle.board ?? []);
	}

	function clearSaveTimer(): void {
		if (saveTimer) {
			clearTimeout(saveTimer);
			saveTimer = undefined;
		}
	}

	function stopTimer(): void {
		if (intervalTimer) {
			clearInterval(intervalTimer);
			intervalTimer = undefined;
		}
	}

	function startTimer(): void {
		stopTimer();
		const currentGame = get(game);
		if (!currentGame || get(won)) return;

		intervalTimer = setInterval(() => {
			const liveGame = get(game);
			if (!liveGame || get(won)) return;
			elapsedTime.set(get(pausedTime) + (Date.now() - liveGame.startTime) / 1000);
		}, 100);
	}

	/** Send a request. If the write limit is exceeded, wait and try again. */
	async function sendQueens(body: string, keepalive: boolean): Promise<void> {
		for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
			const response = await fetch(API_URL, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body,
				keepalive
			});
			if (response.status !== 429) return;
			const seconds = Number(response.headers.get('retry-after')) || 1;
			await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
		}
	}

	/**
	 * Post the requests one after the other. The first save of a new visitor starts the
	 * session, and the completion must use the same session.
	 */
	function postQueens(body: Record<string, unknown>, keepalive = false): void {
		const text = JSON.stringify(body);
		const send = () => sendQueens(text, keepalive).catch(() => {});
		const request: Promise<void> = (lastRequest ? lastRequest.then(send) : send()).then(() => {
			if (lastRequest === request) lastRequest = undefined;
		});
		lastRequest = request;
	}

	function scheduleSave(): void {
		if (get(won)) return;
		const currentGame = get(game);
		if (!currentGame) return;

		clearSaveTimer();
		const serialized = currentGame.serialize();
		saveTimer = setTimeout(() => {
			saveTimer = undefined;
			postQueens({ type: 'save', game: serialized });
		}, 500);
	}

	function recordCompletion(currentGame: QueensGame): void {
		// The server accepts a completion only for a game that it knows. If the last save
		// waits, no save arrived for a visitor who played very fast.
		if (saveTimer) postQueens({ type: 'save', game: currentGame.serialize() });
		clearSaveTimer();
		stopTimer();

		const time = get(pausedTime) + (Date.now() - currentGame.startTime) / 1000;
		elapsedTime.set(time);
		won.set(true);
		sizeTimes.update((sizes) => addResult(sizes, currentGame.puzzle.size, time));

		postQueens({ type: 'complete', game: currentGame.serialize(), time });
	}

	function checkWin(): boolean {
		const currentGame = get(game);
		if (currentGame && currentGame.isSolved()) {
			recordCompletion(currentGame);
			return true;
		}
		return false;
	}

	function setCurrentGame(currentGame: QueensGame | null): void {
		syncGameState(currentGame);
	}

	async function load(): Promise<void> {
		let data: QueensLoadState | null = null;
		try {
			const res = await fetch(API_URL);
			if (res.ok) data = (await res.json()) as QueensLoadState;
		} catch {
			/* offline */
		}

		sizeTimes.set(data?.sizes ?? []);

		if (data?.game) {
			try {
				const currentGame = QueensGame.deserialize(data.game);
				setCurrentGame(currentGame);

				if (currentGame.isSolved()) {
					won.set(true);
					elapsedTime.set(data.completionTime ?? 0);
					stopTimer();
				} else {
					won.set(false);
					pausedTime.set(data.pausedTime);
					currentGame.startTime = Date.now();
					elapsedTime.set(get(pausedTime));
					startTimer();
				}
			} catch (error) {
				console.error('Failed to load saved game', error);
				await startNewGame();
			}
		} else {
			await startNewGame();
		}
	}

	async function startNewGame(
		size: number = Math.floor(Math.random() * (MAX_SIZE - MIN_SIZE + 1)) + MIN_SIZE
	): Promise<void> {
		const puzzle = generatePuzzle(size);
		const currentGame = new QueensGame(puzzle);
		won.set(false);
		elapsedTime.set(0);
		pausedTime.set(0);
		setCurrentGame(currentGame);
		startTimer();
		postQueens({ type: 'new', game: currentGame.serialize() });
	}

	function handleCellClick(row: number, col: number, event: MouseEvent): void {
		const currentGame = get(game);
		if (!currentGame || get(won)) return;

		// The mouse press before this click already put a cross in the cell. A click
		// from the keyboard has no mouse press, and its `detail` is 0.
		if (event.detail > 0 && pressMadeCross) {
			pressMadeCross = false;
			return;
		}

		currentGame.toggleCell(row, col);
		syncGameState(currentGame);
		if (checkWin()) return;
		scheduleSave();
	}

	function handleCellMouseDown(row: number, col: number, event: MouseEvent): void {
		const currentGame = get(game);
		if (!currentGame || get(won)) return;

		event.preventDefault();
		isDragging.set(true);
		pressChangedBoard = false;
		pressMadeCross = crossEmptyCell(currentGame, row, col);
	}

	/** Put a cross in an empty cell. The result is false if the cell is not empty. */
	function crossEmptyCell(currentGame: QueensGame, row: number, col: number): boolean {
		if (currentGame.puzzle.board[row][col].state !== 'empty') return false;
		currentGame.setCross(row, col, !pressChangedBoard);
		pressChangedBoard = true;
		syncGameState(currentGame);
		scheduleSave();
		return true;
	}

	function handleCellMouseEnter(row: number, col: number): void {
		const currentGame = get(game);
		if (!currentGame || get(won) || !get(isDragging)) return;
		crossEmptyCell(currentGame, row, col);
	}

	function handleMouseUp(): void {
		isDragging.set(false);
	}

	function handleUndo(): void {
		const currentGame = get(game);
		if (currentGame && !get(won)) {
			currentGame.undo();
			syncGameState(currentGame);
			scheduleSave();
		}
	}

	function handleClear(): void {
		const currentGame = get(game);
		if (currentGame && !get(won)) {
			currentGame.clear();
			syncGameState(currentGame);
			scheduleSave();
		}
	}

	function dispose(): void {
		const currentGame = get(game);
		if (currentGame && !get(won)) {
			clearSaveTimer();
			stopTimer();
			const totalTime = get(pausedTime) + (Date.now() - currentGame.startTime) / 1000;
			postQueens({ type: 'save', game: currentGame.serialize(), pausedTime: totalTime }, true);
			return;
		}

		clearSaveTimer();
		stopTimer();
	}

	return {
		game,
		board,
		won,
		elapsedTime,
		isDragging,
		pausedTime,
		stats,
		load,
		startNewGame,
		handleCellClick,
		handleCellMouseDown,
		handleCellMouseEnter,
		handleMouseUp,
		handleUndo,
		handleClear,
		dispose
	};
}
