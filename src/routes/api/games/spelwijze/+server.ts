import { json, type RequestHandler } from '@sveltejs/kit';
import { playerTransaction, readState, writeState } from '$lib/server/games/store';
import { isRecord } from '$lib/server/games/validate';
import { spelwijzeSchema } from '../../../spelwijze/state';

function localeKey(url: URL): string {
	return url.searchParams.get('locale') ?? 'en-US';
}

export const GET: RequestHandler = async ({ locals, url }) => {
	const saved = await playerTransaction(locals.uid, (tx) =>
		readState(tx, locals.uid, spelwijzeSchema, localeKey(url))
	);
	return json({ state: saved.status === 'valid' ? saved.state : null });
};

export const POST: RequestHandler = async ({ locals, url, request }) => {
	const body = await request.json().catch(() => null);
	const state = isRecord(body) ? spelwijzeSchema.parse(body) : null;
	if (!state) {
		return json({ ok: false }, { status: 400 });
	}

	const key = localeKey(url);
	const accepted = await playerTransaction(locals.uid, async (tx) => {
		const saved = await readState(tx, locals.uid, spelwijzeSchema, key);
		// A late request or an old tab must not open a completed game again.
		if (
			saved.status === 'valid' &&
			saved.state.gameComplete &&
			saved.state.gameId === state.gameId &&
			!state.gameComplete
		) {
			return false;
		}
		await writeState(tx, locals.uid, spelwijzeSchema, state, key);
		return true;
	});
	return json({ ok: accepted }, { status: accepted ? 200 : 409 });
};
