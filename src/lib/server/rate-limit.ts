import { json, type RequestEvent } from '@sveltejs/kit';
import { getAddressKey } from './client-address';
import { UID_COOKIE } from './session';
import { isUuid } from './uuid';

interface LimitOptions {
	/** The number of requests that a client can send at the same time. */
	burst: number;
	/** The number of requests that a client can send continuously. */
	perSecond: number;
	/** The limiter removes the oldest client if it has more clients than this. */
	maxClients?: number;
}

interface Client {
	tokens: number;
	updatedAt: number;
}

/**
 * A token bucket for each client, in the memory of this process. Compose starts one
 * instance of the app. More instances would need a shared store.
 */
export class RateLimiter {
	/** The clients in the order of their last request. */
	private clients = new Map<string, Client>();
	private options: Required<LimitOptions>;

	constructor(options: LimitOptions) {
		this.options = { maxClients: 10_000, ...options };
	}

	get size(): number {
		return this.clients.size;
	}

	/** Count one request. The result is 0, or the seconds to wait if the limit is exceeded. */
	take(key: string, now = Date.now()): number {
		const { burst, perSecond } = this.options;
		const client = this.clients.get(key) ?? { tokens: burst, updatedAt: now };
		const elapsed = Math.max(0, now - client.updatedAt) / 1000;
		const tokens = Math.min(burst, client.tokens + elapsed * perSecond);
		const isPermitted = tokens >= 1;

		this.clients.delete(key);
		this.clients.set(key, { tokens: isPermitted ? tokens - 1 : tokens, updatedAt: now });
		this.removeOldClients(now);
		return isPermitted ? 0 : Math.ceil((1 - tokens) / perSecond);
	}

	/** Remove each client that has its full limit again, and the clients above the maximum. */
	private removeOldClients(now: number): void {
		const { burst, perSecond, maxClients } = this.options;
		const expiry = now - (burst / perSecond) * 1000;
		for (const [key, { updatedAt }] of this.clients) {
			if (updatedAt > expiry && this.clients.size <= maxClients) break;
			this.clients.delete(key);
		}
	}
}

/**
 * The write limits. Spelwijze sends a maximum of one save each second, and Queens
 * two. The address limits are much higher, because a household, a school, or a proxy
 * without `ADDRESS_HEADER` can put many players behind one address.
 */
export const WRITE_LIMITS = {
	session: { burst: 100, perSecond: 5 },
	address: { burst: 1000, perSecond: 50 },
	/** Writes without a session, because each one can add a user to the database. */
	newSession: { burst: 200, perSecond: 1 }
};

const sessionLimiter = new RateLimiter(WRITE_LIMITS.session);
const addressLimiter = new RateLimiter(WRITE_LIMITS.address);
const newSessionLimiter = new RateLimiter(WRITE_LIMITS.newSession);

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Reply to a request above the limit. The forms of SvelteKit need an action result. */
function tooManyRequests(request: Request, retryAfter: number): Response {
	const init = {
		status: 429,
		headers: { 'retry-after': String(retryAfter), 'cache-control': 'no-store' }
	};
	if (request.headers.get('x-sveltekit-action') === 'true') {
		return json({ type: 'failure', status: 429 }, init);
	}
	return new Response('Too Many Requests', init);
}

type LimitedEvent = Pick<RequestEvent, 'request' | 'cookies' | 'getClientAddress'>;

/** Count a write request before it uses the database. The result is null if it is permitted. */
export function limitWrite(event: LimitedEvent): Response | null {
	if (READ_METHODS.has(event.request.method)) return null;
	const uid = event.cookies.get(UID_COOKIE);
	const retryAfter =
		addressLimiter.take(getAddressKey(event)) || (isUuid(uid) ? sessionLimiter.take(uid) : 0);
	return retryAfter ? tooManyRequests(event.request, retryAfter) : null;
}

/** Count a write request of a visitor that is not in the database. */
export function limitNewSession(event: LimitedEvent): Response | null {
	if (READ_METHODS.has(event.request.method)) return null;
	const retryAfter = newSessionLimiter.take(getAddressKey(event));
	return retryAfter ? tooManyRequests(event.request, retryAfter) : null;
}
