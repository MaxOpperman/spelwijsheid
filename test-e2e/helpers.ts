import { readdirSync } from 'fs';
import { dirname, posix } from 'path';
import { fileURLToPath } from 'url';
import { expect, type Page, type Response } from '@playwright/test';

const ROUTES_DIR = fileURLToPath(new URL('../src/routes', import.meta.url));

/** The path of each page in `src/routes`, so the test also includes new pages. */
export const routes = readdirSync(ROUTES_DIR, { recursive: true, encoding: 'utf-8' })
	.map((file) => file.replaceAll('\\', '/'))
	.filter((file) => posix.basename(file) === '+page.svelte')
	.map((file) => (dirname(file) === '.' ? '/' : `/${dirname(file)}`))
	.sort();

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

/**
 * Open a page that can have no client scripts. In the production build, some pages have
 * `csr = dev`. They show only text, and never become interactive. The result is true if
 * the page has client scripts.
 */
export async function openStaticOrAppPage(page: Page, path: string): Promise<boolean> {
	await page.goto(path);
	const isInteractive = (await page.content()).includes('__sveltekit_');
	if (isInteractive) await waitUntilReady(page);
	return isInteractive;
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
