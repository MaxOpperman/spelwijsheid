import { json, type RequestHandler } from '@sveltejs/kit';
import { parseState } from '$lib/server/games/store';
import { isRecord } from '$lib/server/games/validate';
import { readJson } from '$lib/server/request-body';
import { isLocale, type Locale } from '$lib/stores/locale';
import { getSavedGame, saveGame } from '../../../spelwijze/save.server';
import { spelwijzeSchema } from '../../../spelwijze/state';

/** Get the locale of the game. The result is null if the app does not support it. */
function localeKey(url: URL): Locale | null {
	const locale = url.searchParams.get('locale') ?? 'en-US';
	return isLocale(locale) ? locale : null;
}

const badRequest = () => json({ ok: false }, { status: 400 });

export const GET: RequestHandler = async ({ locals, url }) => {
	const locale = localeKey(url);
	if (!locale) return badRequest();
	return json({ state: await getSavedGame(locals.uid, locale) });
};

export const POST: RequestHandler = async (event) => {
	const locale = localeKey(event.url);
	const body = await readJson(event.request, spelwijzeSchema.maxBytes);
	const state = isRecord(body) ? parseState(spelwijzeSchema, body) : null;
	if (!locale || !state) return badRequest();

	const ok = await saveGame(event, locale, state);
	return json({ ok }, { status: ok ? 200 : 409 });
};
