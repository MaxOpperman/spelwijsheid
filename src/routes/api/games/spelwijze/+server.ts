import { json, type RequestHandler } from '@sveltejs/kit';
import { parseState, playerTransaction, readState, writeState } from '$lib/server/games/store';
import { isRecord } from '$lib/server/games/validate';
import { readJson } from '$lib/server/request-body';
import { ensureUser } from '$lib/server/visitor';
import { isLocale, type Locale } from '$lib/stores/locale';
import { hasProgress, spelwijzeSchema } from '../../../spelwijze/state';

/** Get the locale of the game. The result is null if the app does not support it. */
function localeKey(url: URL): Locale | null {
	const locale = url.searchParams.get('locale') ?? 'en-US';
	return isLocale(locale) ? locale : null;
}

const badRequest = () => json({ ok: false }, { status: 400 });

export const GET: RequestHandler = async ({ locals, url }) => {
	const key = localeKey(url);
	if (!key) return badRequest();
	const saved = await playerTransaction(locals.uid, (tx) =>
		readState(tx, locals.uid, spelwijzeSchema, key)
	);
	return json({ state: saved.status === 'valid' ? saved.state : null });
};

export const POST: RequestHandler = async (event) => {
	const key = localeKey(event.url);
	const body = await readJson(event.request, spelwijzeSchema.maxBytes);
	const state = isRecord(body) ? parseState(spelwijzeSchema, body) : null;
	if (!key || !state) return badRequest();

	// The page makes a new game when it opens. Do not add a user for this game before
	// the visitor starts it.
	if (!event.locals.user && !hasProgress(state)) return json({ ok: true });

	const uid = await ensureUser(event);
	const accepted = await playerTransaction(uid, async (tx) => {
		const saved = await readState(tx, uid, spelwijzeSchema, key);
		// A late request or an old tab must not open a completed game again.
		if (
			saved.status === 'valid' &&
			saved.state.gameComplete &&
			saved.state.gameId === state.gameId &&
			!state.gameComplete
		) {
			return false;
		}
		await writeState(tx, uid, spelwijzeSchema, state, key);
		return true;
	});
	return json({ ok: accepted }, { status: accepted ? 200 : 409 });
};
