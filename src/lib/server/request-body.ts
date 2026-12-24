/** The largest form that the app sends contains the letters of one guess. */
const MAX_FORM_BYTES = 8 * 1024;

/** The largest JSON body of a route without game data. */
const MAX_JSON_BYTES = 4 * 1024;

async function readBytes(request: Request, maxBytes: number): Promise<ArrayBuffer | null> {
	// The request fails if the body is larger than BODY_SIZE_LIMIT or if the client stops.
	const bytes = await request.arrayBuffer().catch(() => null);
	return bytes && bytes.byteLength <= maxBytes ? bytes : null;
}

/** Read a JSON body. The result is undefined if it is too large or not valid. */
export async function readJson(request: Request, maxBytes = MAX_JSON_BYTES): Promise<unknown> {
	const bytes = await readBytes(request, maxBytes);
	if (!bytes) return undefined;
	try {
		return JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		return undefined;
	}
}

/** Read a form. The result is an empty form if the body is too large or not valid. */
export async function readForm(request: Request): Promise<FormData> {
	const bytes = await readBytes(request, MAX_FORM_BYTES);
	const headers = { 'content-type': request.headers.get('content-type') ?? '' };
	return new Response(bytes, { headers }).formData().catch(() => new FormData());
}
