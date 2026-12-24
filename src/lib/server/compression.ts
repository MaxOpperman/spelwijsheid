const TEXT_TYPE = /^(?:text\/(?:html|plain|css|javascript)|application\/json)\b/;

/** Smaller responses do not become smaller with compression. */
const MIN_BYTES = 1024;

/** Return true if the client accepts a response with gzip compression. */
export function acceptsGzip(request: Request): boolean {
	const encodings = (request.headers.get('accept-encoding') ?? '').toLowerCase().split(',');
	return encodings.some((encoding) => {
		const [name, quality = 'q=1'] = encoding.split(';').map((part) => part.trim());
		return name === 'gzip' && Number(quality.replace('q=', '')) > 0;
	});
}

/**
 * Compress a dynamic text response. adapter-node compresses only the static and
 * the prerendered files.
 */
export function compressResponse(request: Request, response: Response): Response {
	const { body, headers, status, statusText } = response;
	if (!body || headers.has('content-encoding')) return response;
	if (!TEXT_TYPE.test(headers.get('content-type') ?? '')) return response;

	headers.append('vary', 'Accept-Encoding');
	const size = Number(headers.get('content-length') ?? MIN_BYTES);
	if (size < MIN_BYTES || !acceptsGzip(request)) return response;

	headers.delete('content-length');
	headers.set('content-encoding', 'gzip');
	// The compressed content needs its own strong ETag.
	const etag = headers.get('etag');
	if (etag) headers.set('etag', etag.replace(/"$/, '-gzip"'));
	return new Response(body.pipeThrough(new CompressionStream('gzip')), {
		status,
		statusText,
		headers
	});
}
