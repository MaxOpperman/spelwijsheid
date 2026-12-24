import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit';
import { building, dev } from '$app/environment';
import { findUser, touchLastSeen } from '$lib/server/user';
import { captureAnalytics, isPageNavigation } from '$lib/server/analytics-capture';
import { startRetentionSchedule } from '$lib/server/retention-schedule';
import {
	UID_COOKIE,
	THEME_COOKIE,
	uidCookieOptions,
	themeCookieOptions
} from '$lib/server/session';
import { describeError, getStackFrames } from '$lib/server/log';
import { limitNewSession, limitWrite } from '$lib/server/rate-limit';
import { isUuid } from '$lib/server/uuid';
import { getChosenTheme } from '$lib/server/visitor';
import { isScannerPath } from '$lib/server/request-filter';
import { compressResponse } from '$lib/server/compression';
import { SECURITY_HEADERS } from '../scripts/security-headers.js';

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

	const response = await respond({ event, resolve });
	for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
		// SvelteKit already gave each page a full policy.
		if (!response.headers.has(name)) response.headers.set(name, value);
	}
	return response;
};

const respond: Handle = async ({ event, resolve }) => {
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

	const limited = limitWrite(event);
	if (limited) return limited;

	const uid = event.cookies.get(UID_COOKIE);
	const user = isUuid(uid) ? await findUser(uid) : undefined;
	event.locals.uid = isUuid(uid) ? uid : crypto.randomUUID();
	event.locals.user = user;

	if (user) {
		// Issue the cookie again so that its lifetime starts again.
		event.cookies.set(UID_COOKIE, user.id, uidCookieOptions);

		// The inline script in app.html reads this cookie to apply the theme before the
		// first paint, also on prerendered pages.
		const isDark = getChosenTheme(user.darkMode, event.cookies);
		if (isDark !== null) {
			event.cookies.set(THEME_COOKIE, isDark ? 'dark' : 'light', themeCookieOptions);
		}

		// Best-effort updates that must not block or fail the request.
		void touchLastSeen(user).catch(() => {});

		// Capture analytics only with consent, and only when the visitor opens a page.
		if (user.consentAnalytics && isPageNavigation(event)) {
			void captureAnalytics(event, user.id).catch(() => {});
		}
	} else {
		const limitedSession = limitNewSession(event);
		if (limitedSession) return limitedSession;
	}

	const response = await resolve(event);
	// Ask the browser to send structured client-hint headers on subsequent navigations.
	response.headers.append(
		'Accept-CH',
		'Sec-CH-UA-Arch, Sec-CH-UA-Platform-Version, Sec-CH-UA-Full-Version-List'
	);
	return compressResponse(event.request, response);
};

/**
 * Log an unexpected error without request data. The default function of SvelteKit
 * logs the full message, and a message of the database contains all query values.
 */
export const handleError: HandleServerError = ({ error, event, status }) => {
	const summary = `[${status}] ${event.request.method} ${event.url.pathname}`;
	if (status < 500) console.warn(summary);
	else if (dev) console.error(summary, error);
	else console.error(`${summary}: ${describeError(error)}\n${getStackFrames(error)}`);
};
