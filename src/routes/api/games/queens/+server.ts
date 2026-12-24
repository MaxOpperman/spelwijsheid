import { json, type RequestHandler } from '@sveltejs/kit';
import { getTotals, recordResult } from '$lib/server/games/results';
import { playerTransaction, readState, writeState } from '$lib/server/games/store';
import {
	isGameTime,
	isSamePuzzle,
	isSolved,
	parseBoard,
	queensSchema
} from '../../../queens/state';

export const GET: RequestHandler = async ({ locals }) => {
	const saved = await playerTransaction(locals.uid, (tx) =>
		readState(tx, locals.uid, queensSchema)
	);
	const game = saved.status === 'valid' ? saved.state : null;
	const totals = await getTotals(locals.uid, 'queens');
	return json({
		game: game && { size: game.size, regions: game.regions, cells: game.cells, moves: game.moves },
		pausedTime: game?.pausedTime ?? 0,
		completionTime: game?.completionTime ?? null,
		sizes: totals.map(({ key, won, totalTimeMs, bestTimeMs }) => ({
			size: Number(key),
			count: won,
			totalTime: totalTimeMs / 1000,
			fastestTime: (bestTimeMs ?? 0) / 1000
		}))
	});
};

/**
 * Save or complete a game.
 *
 * The browser generates the puzzle and measures the time. Thus, the server can
 * prove only that the board agrees with the regions from the start of the game,
 * that it obeys all rules, and that a game has one result. It cannot prove that
 * the puzzle is random, that a person solved it, or that the time is correct.
 */
export const POST: RequestHandler = async ({ locals, request }) => {
	const body = await request.json().catch(() => null);
	const board = parseBoard(body?.game);
	const reply = (status: number) => json({ ok: status === 200 }, { status });
	if (!board) return reply(400);

	const { uid } = locals;
	const { type, time, pausedTime } = body;

	return playerTransaction(uid, async (tx) => {
		const saved = await readState(tx, uid, queensSchema);
		const current = saved.status === 'valid' ? saved.state : null;
		const isCurrent = current !== null && isSamePuzzle(current, board);
		const newGame = {
			...board,
			id: crypto.randomUUID(),
			pausedTime: 0,
			completionTime: null
		};

		switch (type) {
			case 'new': {
				// A request that arrives after the first save must not clear the board.
				if (!isCurrent) await writeState(tx, uid, queensSchema, newGame);
				return reply(200);
			}
			case 'save': {
				if (pausedTime !== undefined && !isGameTime(pausedTime)) return reply(400);
				// A late request or an old tab must not change a completed game, and
				// must not replace a different active game.
				const isCompleted = current !== null && current.completionTime !== null;
				if (current && (isCurrent ? isCompleted : !isCompleted)) return reply(409);
				const game = isCurrent ? { ...current, ...board } : newGame;
				await writeState(tx, uid, queensSchema, {
					...game,
					pausedTime: pausedTime ?? game.pausedTime
				});
				return reply(200);
			}
			case 'complete': {
				if (!isGameTime(time) || time === 0 || !isSolved(board)) return reply(400);
				if (!isCurrent) return reply(409);
				// A repeated request does not change the result.
				if (current.completionTime !== null) return reply(200);
				await writeState(tx, uid, queensSchema, {
					...current,
					...board,
					pausedTime: 0,
					completionTime: time
				});
				await recordResult(tx, uid, {
					id: current.id,
					game: 'queens',
					key: String(board.size),
					won: true,
					durationMs: Math.round(time * 1000)
				});
				return reply(200);
			}
			default:
				return reply(400);
		}
	});
};
