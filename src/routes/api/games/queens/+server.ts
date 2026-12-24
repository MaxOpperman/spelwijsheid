import { json, type RequestHandler } from '@sveltejs/kit';
import { getTotals, recordResult } from '$lib/server/games/results';
import { playerTransaction, readState, writeState } from '$lib/server/games/store';
import { isRecord } from '$lib/server/games/validate';
import { readJson } from '$lib/server/request-body';
import { ensureUser } from '$lib/server/visitor';
import {
	hasMarks,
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
export const POST: RequestHandler = async (event) => {
	const reply = (status: number) => json({ ok: status === 200 }, { status });
	const body = await readJson(event.request, queensSchema.maxBytes);
	const board = isRecord(body) ? parseBoard(body.game) : null;
	if (!isRecord(body) || !board) return reply(400);

	const { type, time, pausedTime } = body;
	if (type === 'save') {
		if (pausedTime !== undefined && !isGameTime(pausedTime)) return reply(400);
	} else if (type === 'complete') {
		if (!isGameTime(time) || time === 0 || !isSolved(board)) return reply(400);
	} else if (type !== 'new') {
		return reply(400);
	}

	// The page makes a new game when it opens. Do not add a user for this game before
	// the first mark. The browser then saves the board, also before the completion.
	if (!event.locals.user) {
		if (type === 'complete') return reply(409);
		if (type === 'new' || !hasMarks(board)) return reply(200);
	}

	const uid = await ensureUser(event);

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
				// A late request or an old tab must not change a completed game, and
				// must not replace a different active game.
				const isCompleted = current !== null && current.completionTime !== null;
				if (current && (isCurrent ? isCompleted : !isCompleted)) return reply(409);
				const game = isCurrent ? { ...current, ...board } : newGame;
				await writeState(tx, uid, queensSchema, {
					...game,
					pausedTime: (pausedTime as number | undefined) ?? game.pausedTime
				});
				return reply(200);
			}
			default: {
				const completionTime = time as number;
				if (!isCurrent) return reply(409);
				// A repeated request does not change the result.
				if (current.completionTime !== null) return reply(200);
				await writeState(tx, uid, queensSchema, {
					...current,
					...board,
					pausedTime: 0,
					completionTime
				});
				await recordResult(tx, uid, {
					id: current.id,
					game: 'queens',
					key: String(board.size),
					won: true,
					durationMs: Math.round(completionTime * 1000)
				});
				return reply(200);
			}
		}
	});
};
