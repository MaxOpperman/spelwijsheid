import { isIP } from 'node:net';
import type { RequestEvent } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';

type AddressEvent = Pick<RequestEvent, 'getClientAddress' | 'request'>;

const FORWARDED_HEADERS = ['forwarded', 'x-forwarded-for', 'x-real-ip'];

let proxyWarningLogged = false;

/**
 * Get the address of the client from adapter-node. It uses the socket address, or
 * the header in `ADDRESS_HEADER` if the server has this variable. The result is
 * null if the header is absent or has no valid address.
 */
export function getClientIp({ getClientAddress }: AddressEvent): string | null {
	try {
		// A socket for IPv4 and IPv6 shows an IPv4 address with this prefix.
		const address = getClientAddress().replace(/^::ffff:(?=\d+\.)/i, '');
		return isIP(address) ? address : null;
	} catch {
		return null;
	}
}

/**
 * Check for a proxy that the configuration does not name. The socket address is then
 * the address of the proxy, which many visitors share. A client can also send these
 * headers, so use the result only to do less, and never to give access.
 */
function hasUnknownProxy({ request }: AddressEvent): boolean {
	if (env.ADDRESS_HEADER || !FORWARDED_HEADERS.some((name) => request.headers.has(name))) {
		return false;
	}
	if (!proxyWarningLogged) {
		proxyWarningLogged = true;
		console.warn(
			'A request has a forwarded address, but ADDRESS_HEADER is not set. If the app is behind a proxy, all visitors share one write limit. See "Reverse proxy" in README.md.'
		);
	}
	return true;
}

/**
 * Get the address for analytics. An address that visitors share would connect
 * persons who do not know each other, so the app does not store it.
 */
export function getAnalyticsIp(event: AddressEvent): string | null {
	return hasUnknownProxy(event) ? null : getClientIp(event);
}

/** Get the key of the client for a limit. One IPv6 client can use a full /64 network. */
export function getAddressKey(event: AddressEvent): string {
	hasUnknownProxy(event);
	const address = getClientIp(event);
	if (!address) return 'unknown';
	if (isIP(address) === 4) return address;

	const [head, tail] = address.split('::').map((part) => part.split(':').filter(Boolean));
	const missing = tail ? 8 - head.length - tail.length : 0;
	const groups = [...head, ...Array<string>(Math.max(0, missing)).fill('0'), ...(tail ?? [])];
	const network = groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
	return `${network.join(':')}::/64`;
}
