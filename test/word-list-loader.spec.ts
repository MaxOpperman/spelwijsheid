import { get, writable } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWordListLoader } from '../src/lib/stores/wordList';

const URLS = { 'en-US': '/lists/us', 'nl-NL': '/lists/nl' };

/** The requests in the order of their start. Each test decides when a response arrives. */
let requests: {
	url: string;
	signal: AbortSignal;
	respond: (response: Response) => void;
	fail: () => void;
}[];
const reload = vi.fn();
let stop = () => {};

beforeEach(() => {
	requests = [];
	reload.mockClear();
	vi.stubGlobal('location', { reload });
	// This network does not react to an abort, so a late response can arrive.
	vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => {
		return new Promise<Response>((resolve, reject) => {
			requests.push({
				url,
				signal,
				respond: resolve,
				fail: () => reject(new TypeError('offline'))
			});
		});
	});
});

afterEach(() => {
	stop();
	vi.unstubAllGlobals();
});

function start(initial = 'en-US') {
	const locale = writable(initial);
	const loader = createWordListLoader(() => URLS);
	stop = loader.follow(locale);
	const status = () => get(loader).status;
	return { locale, loader, status };
}

/** Let the loader process a response. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('createWordListLoader', () => {
	it('downloads the list of the current locale', async () => {
		const { loader, status } = start('nl-NL');
		expect(status()).toBe('loading');
		expect(requests.map(({ url }) => url)).toEqual(['/lists/nl']);

		requests[0].respond(new Response('abdĳ\nreünie'));
		await settle();
		expect(get(loader)).toEqual({ status: 'ready', locale: 'nl-NL', words: ['abdĳ', 'reünie'] });
	});

	it('uses the English list for an unknown locale', () => {
		start('fr-FR');
		expect(requests[0].url).toBe('/lists/us');
	});

	it('ignores a late response for the old locale', async () => {
		const { locale, loader, status } = start();
		locale.set('nl-NL');
		expect(requests[0].signal.aborted).toBe(true);

		requests[0].respond(new Response('hello'));
		await settle();
		expect(status()).toBe('loading');

		requests[1].respond(new Response('hallo'));
		await settle();
		expect(get(loader)).toEqual({ status: 'ready', locale: 'nl-NL', words: ['hallo'] });
	});

	it('ignores a late error for the old locale', async () => {
		const { locale, status } = start();
		locale.set('nl-NL');
		requests[0].fail();
		await settle();
		expect(status()).toBe('loading');
	});

	it.each([
		['the network fails', () => requests[0].fail()],
		['the server fails', () => requests[0].respond(new Response('no', { status: 500 }))]
	])('shows an error and tries again if %s', async (_reason, breakRequest) => {
		const { loader, status } = start();
		breakRequest();
		await settle();
		expect(status()).toBe('error');

		loader.retry();
		expect(status()).toBe('loading');
		requests[1].respond(new Response('hello'));
		await settle();
		expect(status()).toBe('ready');
		expect(reload).not.toHaveBeenCalled();
	});

	it('reloads the page if the server has a different version now', async () => {
		const { loader, status } = start();
		requests[0].respond(new Response('Not Found', { status: 404 }));
		await settle();
		expect(status()).toBe('error');

		loader.retry();
		expect(reload).toHaveBeenCalledOnce();
		expect(requests).toHaveLength(1);
	});

	it('stops the download when the page closes', () => {
		const { locale } = start();
		stop();
		expect(requests[0].signal.aborted).toBe(true);
		locale.set('nl-NL');
		expect(requests).toHaveLength(1);
	});
});
