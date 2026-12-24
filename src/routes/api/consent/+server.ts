import { json, type RequestHandler } from '@sveltejs/kit';
import { setConsent } from '$lib/server/data-lifecycle';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));

	const functional = body.functional !== false; // functional is essential
	const analytics = body.analytics === true;

	await setConsent(locals.uid, { functional, analytics });

	return json({ ok: true, functional, analytics });
};
