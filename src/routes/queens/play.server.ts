import type { RequestEvent } from '@sveltejs/kit';
import { getTotals, recordResult } from '$lib/server/games/results';
import { playerTransaction, readState, writeState } from '$lib/server/games/store';
import { isRecord } from '$lib/server/games/validate';
import { ensureUser } from '$lib/server/visitor';
import type { SavedBoard } from './game';
import {
	hasMarks,
	isGameTime,
	isSamePuzzle,
	isSolved,
	parseBoard,
	queensSchema,
	type QueensState
} from './state';
import type { SizeTimes } from './stats';

/** A change that the browser sends. All times are in seconds. */
export type QueensMove =
	| { type: 'new'; board: SavedBoard }
	| { type: 'save'; board: SavedBoard; pausedTime?: number }
	| { type: 'complete'; board: SavedBoard; time: number };

/** Check a request body. The result is null if it is not valid. */
export function parseMove(body: unknown): QueensMove | null {
	if (!isRecord(body)) return null;
	const { type, time, pausedTime } = body;
	const board = parseBoard(body.game);
	if (!board) return null;

	switch (type) {
		case 'new':
			return { type, board };
		case 'save':
			if (pausedTime !== undefined && !isGameTime(pausedTime)) return null;
			return { type, board, pausedTime };
		case 'complete':
			if (!isGameTime(time) || time === 0 || !isSolved(board)) return null;
			return { type, board, time };
		default:
			return null;
	}
}

/** Get the saved game and the totals of each board size. */
export async function getSavedGame(uid: string) {
	const saved = await playerTransaction(uid, (tx) => readState(tx, uid, queensSchema));
	const game = saved.status === 'valid' ? saved.state : null;
	const totals = await getTotals(uid, 'queens');
	const sizes: SizeTimes[] = totals.map(({ key, won, totalTimeMs, bestTimeMs }) => ({
		size: Number(key),
		count: won,
		totalTime: totalTimeMs / 1000,
		fastestTime: (bestTimeMs ?? 0) / 1000
	}));
	return {
		game: game && { size: game.size, regions: game.regions, cells: game.cells, moves: game.moves },
		pausedTime: game?.pausedTime ?? 0,
		completionTime: game?.completionTime ?? null,
		sizes
	};
}

/**
 * Save or complete a game. The result is false if the move does not agree with the
 * saved game.
 *
 * The browser generates the puzzle and measures the time. Thus, the server can
 * prove only that the board agrees with the regions from the start of the game,
 * that it obeys all rules, and that a game has one result. It cannot prove that
 * the puzzle is random, that a person solved it, or that the time is correct.
 */
export async function playMove(
	visitor: Pick<RequestEvent, 'cookies' | 'locals'>,
	move: QueensMove
): Promise<boolean> {
	const { board } = move;
	// The page makes a new game when it opens. Do not add a user for this game before
	// the first mark. The browser then saves the board, also before the completion.
	if (!visitor.locals.user) {
		if (move.type === 'complete') return false;
		if (move.type === 'new' || !hasMarks(board)) return true;
	}

	const uid = await ensureUser(visitor);

	return playerTransaction(uid, async (tx) => {
		const saved = await readState(tx, uid, queensSchema);
		const current = saved.status === 'valid' ? saved.state : null;
		const isCurrent = current !== null && isSamePuzzle(current, board);
		const newGame: QueensState = {
			...board,
			id: crypto.randomUUID(),
			pausedTime: 0,
			completionTime: null
		};

		switch (move.type) {
			case 'new': {
				// A request that arrives after the first save must not clear the board.
				if (!isCurrent) await writeState(tx, uid, queensSchema, newGame);
				return true;
			}
			case 'save': {
				// A late request or an old tab must not change a completed game, and
				// must not replace a different active game.
				const isCompleted = current !== null && current.completionTime !== null;
				if (current && (isCurrent ? isCompleted : !isCompleted)) return false;
				const game = isCurrent ? { ...current, ...board } : newGame;
				const pausedTime = move.pausedTime ?? game.pausedTime;
				await writeState(tx, uid, queensSchema, { ...game, pausedTime });
				return true;
			}
			case 'complete': {
				if (!isCurrent) return false;
				// A repeated request does not change the result.
				if (current.completionTime !== null) return true;
				await writeState(tx, uid, queensSchema, {
					...current,
					...board,
					pausedTime: 0,
					completionTime: move.time
				});
				await recordResult(tx, uid, {
					id: current.id,
					game: 'queens',
					key: String(board.size),
					won: true,
					durationMs: Math.round(move.time * 1000)
				});
				return true;
			}
		}
	});
}
