import type { Handle, ServerInit } from '@sveltejs/kit';
import { building, dev } from '$app/environment';
import { getOrCreateUser, touchLastSeen } from '$lib/server/user';
import { captureAnalytics } from '$lib/server/analytics-capture';
import { startRetentionSchedule } from '$lib/server/retention-schedule';
import {
	UID_COOKIE,
	THEME_COOKIE,
	uidCookieOptions,
	themeCookieOptions
} from '$lib/server/session';
import { isScannerPath } from '$lib/server/request-filter';
import { compressResponse } from '$lib/server/compression';

/** The published word lists are public and cacheable, so they have no session. */
const WORD_LIST_ROUTE = '/api/word-lists/[name]/[locale]/[version]';

/**
 * Start the daily retention task when the production server starts. The build,
 * the prerendering, and the development server (also used by the e2e tests) do
 * not start it.
 */
export const init: ServerInit = () => {
	if (building || dev) return;
	startRetentionSchedule();
};

export const handle: Handle = async ({ event, resolve }) => {
	// During prerendering (build time) there is no real request and no database.
	if (building) {
		return resolve(event);
	}

	// Reject common secret and CMS scanner probes before they create a user or
	// trigger any database, analytics, or application work.
	if (isScannerPath(event.url.pathname)) {
		return new Response('Not Found', {
			status: 404,
			headers: { 'cache-control': 'no-store' }
		});
	}

	if (event.route.id === WORD_LIST_ROUTE) {
		return resolve(event);
	}

	const existingUid = event.cookies.get(UID_COOKIE);
	const user = await getOrCreateUser(existingUid);

	// (Re)issue the persistent cookie so its lifetime keeps rolling forward.
	event.cookies.set(UID_COOKIE, user.id, uidCookieOptions);

	// Readable cookie consumed by the inline theme script in app.html to apply
	// the saved theme before first paint (no flash), even on prerendered pages.
	event.cookies.set(THEME_COOKIE, user.darkMode ? 'dark' : 'light', themeCookieOptions);

	event.locals.uid = user.id;
	event.locals.user = user;

	// Best-effort updates that must not block or fail the request.
	void touchLastSeen(user.id).catch(() => {});

	// Capture analytics only with consent.
	if (user.consentAnalytics) {
		void captureAnalytics(event, user.id).catch(() => {});
	}

	const response = await resolve(event);
	// Ask the browser to send structured client-hint headers on subsequent navigations.
	response.headers.append(
		'Accept-CH',
		'Sec-CH-UA-Arch, Sec-CH-UA-Platform-Version, Sec-CH-UA-Full-Version-List'
	);
	return compressResponse(event.request, response);
};
