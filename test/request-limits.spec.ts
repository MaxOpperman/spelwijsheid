import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { env } = vi.hoisted(() => ({ env: {} as Record<string, string | undefined> }));
vi.mock('$env/dynamic/private', () => ({ env }));

type Address = typeof import('../src/lib/server/client-address');

const { RateLimiter } = await import('../src/lib/server/rate-limit');
const { readForm, readJson } = await import('../src/lib/server/request-body');
const { startGeneration, stopGeneration } = await import('../src/routes/pinpoint/generation');
const { describeError, getStackFrames } = await import('../src/lib/server/log');

describe('RateLimiter', () => {
	it('permits a burst, and then the continuous rate', () => {
		const limiter = new RateLimiter({ burst: 2, perSecond: 0.5 });
		expect([limiter.take('a', 0), limiter.take('a', 0)]).toEqual([0, 0]);
		expect(limiter.take('a', 0)).toBe(2);
		expect(limiter.take('a', 1000)).toBe(1);
		expect(limiter.take('b', 1000)).toBe(0);
		expect(limiter.take('a', 2000)).toBe(0);
		expect(limiter.take('a', 2000)).toBe(2);
		// A clock that goes back must not remove the limit or make it longer.
		expect(limiter.take('a', 0)).toBe(2);
	});

	it('removes old clients, and never has more than the maximum', () => {
		const limiter = new RateLimiter({ burst: 10, perSecond: 1, maxClients: 3 });
		for (const key of ['a', 'b', 'c', 'a', 'd']) limiter.take(key, 0);
		expect(limiter.size).toBe(3);
		limiter.take('e', 9_999);
		expect(limiter.size).toBe(3);
		limiter.take('f', 10_000);
		expect(limiter.size).toBe(2);
	});
});

describe('request body', () => {
	/** A request for which the adapter stops the body, for example above BODY_SIZE_LIMIT. */
	const stopped = () =>
		new Request('http://localhost', {
			method: 'POST',
			body: new ReadableStream({ pull: (controller) => controller.error(new Error('too large')) }),
			duplex: 'half'
		} as RequestInit);

	it('has no value if it is stopped, too large, or not valid', async () => {
		const post = (body: string) => new Request('http://localhost', { method: 'POST', body });
		expect(await readJson(post('{"a":1}'), 7)).toEqual({ a: 1 });
		expect(await readJson(post('{"a":1}'), 6)).toBeUndefined();
		expect(await readJson(post('{'))).toBeUndefined();
		expect(await readJson(stopped())).toBeUndefined();
		expect([...(await readForm(stopped())).keys()]).toEqual([]);
	});
});

describe('Pinpoint generations', () => {
	it('start one time for each visitor, and stop when the visitor stops', async () => {
		const states: boolean[] = [];
		let finish = () => {};
		const work = vi.fn(async (isCurrent: () => boolean) => {
			await new Promise<void>((resolve) => (finish = resolve));
			states.push(isCurrent());
		});
		Object.assign(env, { PINPOINT_MAX_CONCURRENT: '1', PINPOINT_MAX_QUEUE: '0' });
		expect(['a', 'a', 'b'].map((uid) => startGeneration(uid, work))).toEqual([true, true, false]);
		expect(work).toHaveBeenCalledTimes(1);
		stopGeneration('a');
		finish();
		await vi.waitFor(() => expect(states).toEqual([false]));
	});
});

describe('client address', () => {
	let address: Address;
	let warn: ReturnType<typeof vi.spyOn>;

	beforeEach(async () => {
		vi.resetModules();
		env.ADDRESS_HEADER = undefined;
		warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		address = await import('../src/lib/server/client-address');
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	const event = (value: string, headers: HeadersInit = {}) => ({
		getClientAddress: () => value,
		request: new Request('http://localhost', { headers })
	});
	const FORWARDED = { 'x-forwarded-for': '198.51.100.1' };

	it('ignores the forwarded headers', () => {
		expect(address.getClientIp(event('192.0.2.1', FORWARDED))).toBe('192.0.2.1');
		expect(address.getAddressKey(event('192.0.2.1', FORWARDED))).toBe('192.0.2.1');
	});

	it.each([
		['192.0.2.1', '192.0.2.1', '192.0.2.1'],
		['::ffff:192.0.2.1', '192.0.2.1', '192.0.2.1'],
		['2001:DB8:0:1:2:3:4:5', '2001:DB8:0:1:2:3:4:5', '2001:db8:0:1::/64'],
		['2001:db8::5', '2001:db8::5', '2001:db8:0:0::/64'],
		['::1', '::1', '0:0:0:0::/64'],
		['2001:db8:0:1:2:3:4::', '2001:db8:0:1:2:3:4::', '2001:db8:0:1::/64'],
		['no address', null, 'unknown'],
		['', null, 'unknown']
	])('reads the address "%s"', (value, ip, key) => {
		expect(address.getClientIp(event(value))).toBe(ip);
		expect(address.getAddressKey(event(value))).toBe(key);
		expect(warn).not.toHaveBeenCalled();
	});

	it('has no address if the configured header is absent', () => {
		const getClientAddress = () => {
			throw new Error('Address header was specified but is absent from request');
		};
		expect(address.getClientIp({ ...event(''), getClientAddress })).toBeNull();
	});

	it('does not use the address of an unknown proxy for analytics, and warns one time', () => {
		expect(address.getAnalyticsIp(event('192.0.2.1'))).toBe('192.0.2.1');
		expect(address.getAnalyticsIp(event('192.0.2.1', FORWARDED))).toBeNull();
		expect(address.getAnalyticsIp(event('192.0.2.1', { 'x-real-ip': '1.1.1.1' }))).toBeNull();
		expect(warn).toHaveBeenCalledTimes(1);
		expect(String(warn.mock.calls[0])).not.toMatch(/192|198/);

		env.ADDRESS_HEADER = 'x-forwarded-for';
		expect(address.getAnalyticsIp(event('198.51.100.1', FORWARDED))).toBe('198.51.100.1');
	});
});

describe('describeError', () => {
	it.each([
		[new Error('The new state is not valid.'), 'Error The new state is not valid.'],
		[new TypeError('value'), 'TypeError'],
		[
			Object.assign(new Error('connect 192.0.2.1'), { code: 'ECONNREFUSED' }),
			'Error code=ECONNREFUSED'
		],
		[new Error('outer', { cause: new SyntaxError('body') }), 'Error outer cause=(SyntaxError)'],
		['body', 'A value of the type string']
	])('describes an error without external text (%#)', (error, text) => {
		expect(describeError(error)).toBe(text);
	});

	it('has stack frames only for an error', () => {
		expect(getStackFrames('body')).toBe('');
		expect(getStackFrames(new Error('secret\nsecond line'))).toMatch(/^\s+at /);
		expect(getStackFrames(new Error('secret\nsecond line'))).not.toMatch(/secret|second/);
	});
});
