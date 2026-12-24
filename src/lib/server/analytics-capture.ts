import type { RequestEvent } from '@sveltejs/kit';
import { recordVisit, updateAnalytics, type AnalyticsPatch } from './analytics-fields';
import { lookupGeo, lookupIsp, parseClientHints, parseUserAgent } from './analytics';
import { getAnalyticsIp } from './client-address';
import { coupleInstance } from './identity-matching';

/**
 * Check if a request opens a page: a document, or the data that the client router gets
 * for a page. If the page loads its data again, for example after a guess in Wordle, the
 * request comes from the same page.
 */
export function isPageNavigation({ request, route, url, isDataRequest }: RequestEvent): boolean {
	if (request.method !== 'GET' || !route.id || route.id.startsWith('/api/')) return false;
	const referrer = URL.parse(request.headers.get('referer') ?? '');
	return !isDataRequest || referrer?.pathname !== url.pathname;
}

/**
 * Store the analytics data of one page navigation. This function runs at the same time as
 * the route, so the visitor can withdraw consent before it is complete. Each
 * write checks the consent in its own statement and then changes nothing.
 */
export async function captureAnalytics(event: RequestEvent, userId: string): Promise<void> {
	const { headers } = event.request;
	const ip = getAnalyticsIp(event);
	const hints = parseClientHints(headers);
	const [geo, asnInfo] = await Promise.all([lookupGeo(ip), lookupIsp(ip)]);
	const patch: AnalyticsPatch = {
		ip,
		...asnInfo,
		...geo,
		...parseUserAgent(headers.get('user-agent'))
	};
	if (hints.cpuArch) patch.cpuArch = hints.cpuArch;
	if (hints.osPlatformVersion) patch.osPlatformVersion = hints.osPlatformVersion;
	if (hints.browserFullVersion) patch.browserFullVersion = hints.browserFullVersion;
	// Only set these when present so we keep the first-touch referrer / language
	// rather than nulling them on subsequent requests that omit the header.
	const language = headers.get('accept-language');
	if (language) patch.languageHeader = language;
	const referrer = headers.get('referer');
	if (referrer) patch.referrer = referrer;

	await updateAnalytics(userId, patch);
	await recordVisit(userId);
	// Group this instance with other devices/browsers of the same person.
	await coupleInstance(userId);
}
