/**
 * The security headers for each response. `hooks.server.ts` adds them to the
 * responses of SvelteKit, and `server.js` adds them to the static and prerendered
 * files. SvelteKit adds the full Content Security Policy to each page.
 */

/** The rules that SvelteKit cannot put in the `<meta>` policy of a prerendered page. */
const BASE_POLICY =
	"base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";

export const SECURITY_HEADERS = {
	'content-security-policy': BASE_POLICY,
	'permissions-policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
	'referrer-policy': 'strict-origin-when-cross-origin',
	'x-content-type-options': 'nosniff',
	'x-frame-options': 'DENY'
};
