import { json, type RequestHandler } from '@sveltejs/kit';
import { setConsent } from '$lib/server/data-lifecycle';
import { isRecord } from '$lib/server/games/validate';
import { readJson } from '$lib/server/request-body';
import { ensureUser } from '$lib/server/visitor';

const isOptionalBoolean = (value: unknown) => value === undefined || typeof value === 'boolean';

export const POST: RequestHandler = async (event) => {
	const body = await readJson(event.request);
	if (
		!isRecord(body) ||
		!isOptionalBoolean(body.functional) ||
		!isOptionalBoolean(body.analytics)
	) {
		return json({ ok: false }, { status: 400 });
	}

	const functional = body.functional !== false; // functional is essential
	const analytics = body.analytics === true;

	await setConsent(await ensureUser(event), { functional, analytics });

	return json({ ok: true, functional, analytics });
};
