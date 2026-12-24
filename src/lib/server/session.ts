/** Name of the persistent user-identifier cookie. Only a visitor with stored data has it. */
export const UID_COOKIE = 'uid';

/** Readable cookie mirroring the saved theme, used by the inline theme script. */
export const THEME_COOKIE = 'theme';

/**
 * Version tag for the current consent copy. Bump this whenever the consent
 * wording or the categories of data collected change, so stored consent can be
 * matched against the policy the user actually agreed to.
 *
 * Version 2026-12-24 stores less location data than version 2026-07-01, and it
 * adds no data category. Thus, consent for the older version stays valid, and the
 * stored row keeps the version that the visitor accepted. If a new version adds a
 * category, the app must ask the visitors with an older version again.
 */
export const CONSENT_VERSION = '2026-12-24';

/** How long analytics data may be retained after the last consent decision. */
export const DATA_RETENTION_DAYS = 365;

/**
 * The app writes the last visit of a user at most one time in this period. The stored
 * time can thus be one hour too old, and the app can delete an inactive user one hour early.
 */
export const LAST_SEEN_INTERVAL_MS = 60 * 60 * 1000;

/** The app deletes a user without consent and game data after this inactive period. */
export const INACTIVE_USER_DAYS = 30;

/** The app deletes a Pinpoint game after this period. */
export const PINPOINT_LIFETIME_MS = 24 * 60 * 60 * 1000;

/**
 * Persistent UUID cookie options. Max-Age is capped at ~400 days by modern
 * browsers (Chrome), so we use that ceiling to keep the session as durable as
 * possible.
 */
export const UID_COOKIE_MAX_AGE = 400 * 24 * 60 * 60; // seconds

export const uidCookieOptions = {
	path: '/',
	httpOnly: true,
	sameSite: 'lax' as const,
	secure: process.env.NODE_ENV === 'production',
	maxAge: UID_COOKIE_MAX_AGE
};

/**
 * Theme cookie is readable by client JS (not httpOnly) so the inline script in
 * app.html can apply the saved theme before first paint.
 */
export const themeCookieOptions = {
	path: '/',
	httpOnly: false,
	sameSite: 'lax' as const,
	secure: process.env.NODE_ENV === 'production',
	maxAge: UID_COOKIE_MAX_AGE
};
