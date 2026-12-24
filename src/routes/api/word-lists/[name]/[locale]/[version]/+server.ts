import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { acceptsGzip } from '$lib/server/compression';
import { findWordList } from '$lib/server/word-lists';
import type { RequestHandler } from './$types';

const decompress = promisify(gunzip);

/**
 * Supply a published word list. The URL contains the version of the content, so
 * the browser can keep the list. This route has no session: see hooks.server.ts.
 */
export const GET: RequestHandler = async ({ params, request }) => {
	const list = await findWordList(params.name, params.locale, params.version);
	if (!list) {
		return new Response('Not Found', { status: 404, headers: { 'cache-control': 'no-store' } });
	}

	const headers = {
		'content-type': 'text/plain; charset=utf-8',
		'cache-control': 'public, max-age=31536000, immutable',
		vary: 'Accept-Encoding'
	};
	// All browsers accept gzip. Decompress for other clients, and do not keep a second copy.
	if (!acceptsGzip(request)) {
		return new Response(await decompress(list), {
			headers: { ...headers, etag: `"${params.version}"` }
		});
	}
	return new Response(list, {
		headers: {
			...headers,
			'content-encoding': 'gzip',
			'content-length': String(list.byteLength),
			etag: `"${params.version}-gzip"`
		}
	});
};
