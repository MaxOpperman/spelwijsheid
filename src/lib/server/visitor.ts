import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { db } from './db';
import type { User } from './db/schema';
import { THEME_COOKIE, UID_COOKIE, uidCookieOptions } from './session';
import { getOrCreateUser } from './user';

/**
 * Get the id of the visitor, and first create the user if the visitor has none. Call
 * this function only immediately before the app stores data of the visitor. A visitor
 * who only reads pages thus gets no user and no `uid` cookie.
 *
 * In a transaction, supply it as the executor.
 */
export async function ensureUser(
	{ locals, cookies }: Pick<RequestEvent, 'locals' | 'cookies'>,
	executor: Parameters<typeof getOrCreateUser>[1] = db
): Promise<string> {
	if (!locals.user) {
		// The theme cookie can be older than the user, because the app deletes inactive users.
		const darkMode = cookies.get(THEME_COOKIE) === 'dark';
		locals.user = await getOrCreateUser(locals.uid, executor, { darkMode });
		locals.uid = locals.user.id;
		cookies.set(UID_COOKIE, locals.uid, uidCookieOptions);
	}
	return locals.uid;
}

/**
 * Get the theme that the visitor selected. The result is null if the visitor made no
 * choice: the user has the default value, and there is no theme cookie. The browser
 * then uses the theme of the operating system.
 */
export function getChosenTheme(darkMode: User['darkMode'], cookies: Cookies): boolean | null {
	return darkMode || cookies.get(THEME_COOKIE) !== undefined ? darkMode : null;
}
