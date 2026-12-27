import { json, type RequestHandler } from '@sveltejs/kit';
import { readJson } from '$lib/server/request-body';
import { getSavedGame, parseMove, playMove } from '../../../queens/play.server';
import { queensSchema } from '../../../queens/state';

export const GET: RequestHandler = async ({ locals }) => json(await getSavedGame(locals.uid));

/** Save or complete a game. */
export const POST: RequestHandler = async (event) => {
	const move = parseMove(await readJson(event.request, queensSchema.maxBytes));
	if (!move) return json({ ok: false }, { status: 400 });

	const ok = await playMove(event, move);
	return json({ ok }, { status: ok ? 200 : 409 });
};
