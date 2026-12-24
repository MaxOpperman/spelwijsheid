import { json, type RequestHandler } from '@sveltejs/kit';
import { deleteUser } from '$lib/server/data-lifecycle';
import { THEME_COOKIE, UID_COOKIE } from '$lib/server/session';
import { forgetPlayer } from '../../pinpoint/logic';

/** All cookies that the app sets. */
const APP_COOKIES = [
	UID_COOKIE,
	THEME_COOKIE,
	'locale',
	'wordle-length',
	'wordle-impossible-length'
];

/** Delete all data of the visitor, and end the session. */
export const DELETE: RequestHandler = async ({ locals, cookies }) => {
	forgetPlayer(locals.uid);
	await deleteUser(locals.uid);
	// `hooks.server.ts` can set the session cookies again before this handler runs.
	// The last operation applies, so the browser removes them.
	for (const name of APP_COOKIES) cookies.delete(name, { path: '/' });
	return json({ ok: true });
};
