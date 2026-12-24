import { json, type RequestHandler } from '@sveltejs/kit';
import { parseDeviceSignals } from '$lib/server/device-signals';
import { readJson } from '$lib/server/request-body';
import { updateDeviceSignals } from '$lib/server/user';

export const POST: RequestHandler = async ({ request, locals }) => {
	// Screen size is analytics data: only store it with analytics consent.
	if (!locals.user?.consentAnalytics) {
		return json({ ok: false, reason: 'no-consent' });
	}

	const signals = parseDeviceSignals(await readJson(request));
	if (!signals) return json({ ok: false }, { status: 400 });

	await updateDeviceSignals(locals.uid, signals);

	return json({ ok: true });
};
