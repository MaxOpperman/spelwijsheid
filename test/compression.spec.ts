import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { acceptsGzip, compressResponse } from '../src/lib/server/compression';

const PAGE = '<p>word</p>'.repeat(500);

const request = (encoding?: string) =>
	new Request('http://localhost/', { headers: encoding ? { 'accept-encoding': encoding } : {} });

function page(headers: Record<string, string> = {}, body: string | null = PAGE) {
	return new Response(body, { status: 201, headers: { 'content-type': 'text/html', ...headers } });
}

describe('acceptsGzip', () => {
	it.each([
		['gzip', true],
		['br, GZIP;q=0.5', true],
		['deflate, gzip; q=0', false],
		['gzip;q=0.000', false],
		['br', false],
		[undefined, false]
	])('reads %s', (header, expected) => {
		expect(acceptsGzip(request(header))).toBe(expected);
	});
});

describe('compressResponse', () => {
	it('compresses text, and keeps the status and the cookies', async () => {
		const response = page({ 'content-length': String(PAGE.length), etag: '"abc"' });
		response.headers.append('set-cookie', 'a=1');
		response.headers.append('set-cookie', 'b=2');

		const compressed = compressResponse(request('gzip'), response);

		expect(compressed.status).toBe(201);
		expect(compressed.headers.get('content-encoding')).toBe('gzip');
		expect(compressed.headers.get('vary')).toBe('Accept-Encoding');
		expect(compressed.headers.get('etag')).toBe('"abc-gzip"');
		expect(compressed.headers.has('content-length')).toBe(false);
		expect(compressed.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
		const body = await compressed.arrayBuffer();
		expect(body.byteLength).toBeLessThan(PAGE.length / 10);
		expect(gunzipSync(body).toString()).toBe(PAGE);
	});

	it('compresses JSON without an ETag', () => {
		const response = page({ 'content-type': 'application/json' });
		const compressed = compressResponse(request('gzip'), response);
		expect(compressed.headers.get('content-encoding')).toBe('gzip');
		expect(compressed.headers.has('etag')).toBe(false);
	});

	it('does not compress for a client without gzip, but tells caches about the header', async () => {
		const response = compressResponse(request('br'), page());
		expect(response.headers.has('content-encoding')).toBe(false);
		expect(response.headers.get('vary')).toBe('Accept-Encoding');
		expect(await response.text()).toBe(PAGE);
	});

	it.each([
		['small', page({ 'content-length': '20' })],
		['empty', page({}, null)],
		['compressed', page({ 'content-encoding': 'br' })],
		['image', page({ 'content-type': 'image/png' })],
		['untyped', new Response(new Uint8Array(2000))]
	])('does not change the body of an %s response', (_kind, response) => {
		expect(compressResponse(request('gzip'), response)).toBe(response);
	});
});
