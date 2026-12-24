import { expect, type Page, type Response } from '@playwright/test';

/**
 * Wait until the app is interactive. The root layout sets `data-app-ready` on
 * <html> after hydration and after it applies the `/api/session` response.
 * Before that time, a click has no handler, or the session response can
 * replace the result of the click.
 */
async function waitUntilReady(page: Page): Promise<void> {
	// The first page load compiles the client modules, so permit more time.
	await expect(page.locator('html')).toHaveAttribute('data-app-ready', 'true', {
		timeout: 20_000
	});
}

/** Open a page and wait until it is interactive. */
export async function openPage(page: Page, path: string): Promise<void> {
	await page.goto(path);
	await waitUntilReady(page);
}

/** Reload the page and wait until it is interactive. */
export async function reloadPage(page: Page): Promise<void> {
	await page.reload();
	await waitUntilReady(page);
}

/**
 * Do an action and wait for the POST request that it causes. The waiter exists
 * before the action starts, so a fast response is not missed.
 *
 * `field` identifies the request by a key in its JSON body. Different features
 * post to the same endpoint: for example, the layout also posts the timezone
 * to `/api/preferences`.
 */
export async function actAndWaitForPost(
	page: Page,
	path: string,
	field: string,
	action: () => Promise<void>
): Promise<Response> {
	const [response] = await Promise.all([
		page.waitForResponse((r) => {
			const request = r.request();
			return (
				request.method() === 'POST' &&
				new URL(r.url()).pathname === path &&
				field in (request.postDataJSON() ?? {})
			);
		}),
		action()
	]);
	expect(response.ok()).toBe(true);
	return response;
}
