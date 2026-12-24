import { json, type RequestHandler } from '@sveltejs/kit';
import { parsePreferences } from '$lib/server/preferences';
import { readJson } from '$lib/server/request-body';
import { THEME_COOKIE, themeCookieOptions } from '$lib/server/session';
import { updatePreferences } from '$lib/server/user';
import { ensureUser } from '$lib/server/visitor';

export const POST: RequestHandler = async (event) => {
	const patch = parsePreferences(await readJson(event.request));
	if (!patch) return json({ ok: false }, { status: 400 });

	await updatePreferences(await ensureUser(event), patch);

	if (patch.darkMode !== undefined) {
		event.cookies.set(THEME_COOKIE, patch.darkMode ? 'dark' : 'light', themeCookieOptions);
	}

	return json({ ok: true });
};
