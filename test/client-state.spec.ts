import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

const { environment } = vi.hoisted(() => ({ environment: { browser: true } }));
vi.mock('$app/environment', () => ({
	get browser() {
		return environment.browser;
	}
}));
vi.mock('$app/paths', () => ({ base: '' }));

/** The JSON requests that the app sent, in order. */
let posts: { path: string; body: Record<string, unknown> }[];
let respond: (path: string) => Promise<Response>;

beforeEach(() => {
	vi.resetModules();
	posts = [];
	respond = async () => new Response('{}');
	const classes = new Set<string>();
	vi.stubGlobal('document', {
		cookie: '',
		documentElement: {
			classList: {
				contains: (name: string) => classes.has(name),
				add: (name: string) => classes.add(name),
				remove: (name: string) => classes.delete(name)
			}
		}
	});
	vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600 });
	vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
		posts.push({ path, body: JSON.parse(String(init.body ?? '{}')) });
		return respond(path);
	});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const undecided = { consentDecided: false, consentFunctional: false, consentAnalytics: false };
const refused = { consentDecided: true, consentFunctional: true, consentAnalytics: false };
const accepted = { ...refused, consentAnalytics: true };
const consentPosts = () => posts.filter(({ path }) => path === '/api/consent');

describe('consent state', () => {
	const load = () => import('../src/lib/stores/consent');

	it('uses the server state if the visitor made no choice in this page load', async () => {
		const { consent, setConsentFromServer } = await load();
		setConsentFromServer(accepted);
		expect(get(consent)).toEqual({ decided: true, functional: true, analytics: true });
		expect(posts).toEqual([]);
	});

	it.each([
		['has no choice', undecided, false],
		['has an older choice', accepted, false],
		['has an older refusal', refused, true]
	])('keeps the choice and stores it again if a late response %s', async (_, state, choice) => {
		const { consent, saveConsent, setConsentFromServer } = await load();
		await saveConsent(choice);

		setConsentFromServer(state);

		expect(get(consent)).toMatchObject({ decided: true, analytics: choice });
		await vi.waitFor(() => expect(consentPosts()).toHaveLength(2));
		expect(consentPosts()[1].body).toEqual({ functional: true, analytics: choice });
	});

	it('does not store the choice again if the late response has the same choice', async () => {
		const { saveConsent, setConsentFromServer } = await load();
		await saveConsent(false);
		setConsentFromServer(refused);
		expect(consentPosts()).toHaveLength(1);
	});

	it('sends the device data only after consent', async () => {
		const { saveConsent } = await load();
		await saveConsent(false);
		expect(posts.map(({ path }) => path)).toEqual(['/api/consent']);
		await saveConsent(true);
		expect(posts.map(({ path }) => path).slice(1)).toEqual(['/api/consent', '/api/device']);
	});

	it.each([
		[true, 'dark'],
		[false, 'light']
	])('sends the theme of the operating system (dark: %s)', async (matches, colorScheme) => {
		vi.stubGlobal('window', { matchMedia: () => ({ matches }) });
		const { reportDevice } = await load();
		await reportDevice();
		expect(posts).toMatchObject([{ path: '/api/device', body: { colorScheme } }]);
	});

	it.each([
		['refuses the request', async () => new Response('', { status: 500 })],
		['is not available', async () => Promise.reject(new Error('offline'))]
	])('restores the previous state if the server %s', async (_, response) => {
		const { consent, saveConsent } = await load();
		respond = response;
		expect(await saveConsent(true)).toBe(false);
		expect(get(consent).decided).toBe(false);
		expect(posts).toHaveLength(1);
	});

	it('keeps a newer choice if an older request fails', async () => {
		const { consent, saveConsent } = await load();
		let fail = () => {};
		respond = () =>
			new Promise((resolve) => (fail = () => resolve(new Response('', { status: 500 }))));
		const first = saveConsent(true);
		respond = async () => new Response('{}');
		await saveConsent(false);

		fail();

		expect(await first).toBe(false);
		expect(get(consent)).toMatchObject({ decided: true, analytics: false });
	});
});

describe('state on the server', () => {
	beforeEach(() => {
		environment.browser = false;
		vi.stubGlobal('document', undefined);
		vi.stubGlobal('window', undefined);
	});

	afterEach(() => {
		environment.browser = true;
	});

	it('has the default theme, and writes nothing', async () => {
		const { darkMode, toggleDarkMode } = await import('../src/lib/stores/darkMode');
		expect(get(darkMode)).toBe(false);
		toggleDarkMode();
		expect(get(darkMode)).toBe(true);
		expect(posts).toEqual([]);
	});

	it('sends no device data', async () => {
		const { reportDevice } = await import('../src/lib/stores/consent');
		await reportDevice();
		expect(posts).toEqual([]);
	});
});

describe('theme state', () => {
	const load = () => import('../src/lib/stores/darkMode');

	it('uses the server theme if the visitor made no choice in this page load', async () => {
		const { darkMode, setDarkModeFromServer } = await load();
		setDarkModeFromServer(true);
		expect(get(darkMode)).toBe(true);
		expect(document.documentElement.classList.contains('dark')).toBe(true);
	});

	it('does not write a theme that is the same on the server', async () => {
		const { setDarkModeFromServer } = await load();
		setDarkModeFromServer(false);
		expect(posts).toEqual([]);
	});

	it('keeps the choice and stores it again if a late response has an older theme', async () => {
		const { darkMode, setDarkModeFromServer, toggleDarkMode } = await load();
		toggleDarkMode();

		setDarkModeFromServer(false);

		expect(get(darkMode)).toBe(true);
		expect(document.cookie).toContain('theme=dark');
		expect(posts.map(({ body }) => body)).toEqual([{ darkMode: true }, { darkMode: true }]);
		toggleDarkMode();
		expect(document.documentElement.classList.contains('dark')).toBe(false);
		expect(document.cookie).toContain('theme=light');
	});
});

describe('deleteAllData', () => {
	const removeItem = vi.fn();
	const load = () => import('../src/lib/utils/delete-data');

	beforeEach(() => {
		removeItem.mockClear();
		vi.stubGlobal('localStorage', { removeItem });
	});

	it('deletes the data on the server and the locale in the browser', async () => {
		const { deleteAllData } = await load();
		expect(await deleteAllData()).toBe(true);
		expect(posts[0].path).toBe('/api/user');
		expect(removeItem).toHaveBeenCalledWith('locale');
	});

	it.each([
		['refuses the request', async () => new Response('', { status: 500 })],
		['is not available', async () => Promise.reject(new Error('offline'))]
	])('keeps the browser data if the server %s', async (_, response) => {
		const { deleteAllData } = await load();
		respond = response;
		expect(await deleteAllData()).toBe(false);
		expect(removeItem).not.toHaveBeenCalled();
	});
});
