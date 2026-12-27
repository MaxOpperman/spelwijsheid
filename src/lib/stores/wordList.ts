import { writable, type Readable } from 'svelte/store';
import { parseWordList } from '$lib/word-lists';

export type WordListState =
	| { status: 'loading' }
	| { status: 'error' }
	| { status: 'ready'; locale: string; words: string[] };

export interface WordListLoader extends Readable<WordListState> {
	/** Download the list for each new value of the locale. Returns a function that stops this. */
	follow: (locale: Readable<string>) => () => void;
	/** Try again after an error. */
	retry: () => void;
}

/** Create a loader for one published list. `getUrls` gives the URL for each locale. */
export function createWordListLoader(getUrls: () => Record<string, string>): WordListLoader {
	const { subscribe, set } = writable<WordListState>({ status: 'loading' });
	let currentLocale = '';
	/** True if the server does not have this version of the list now. */
	let outdated = false;
	let controller = new AbortController();

	async function load() {
		controller.abort();
		controller = new AbortController();
		// A late response for an earlier request must not replace the current state.
		const { signal } = controller;
		const locale = currentLocale;
		const urls = getUrls();

		outdated = false;
		set({ status: 'loading' });
		let status = 0;
		try {
			const response = await fetch(urls[locale] ?? urls['en-US'], { signal });
			status = response.status;
			if (!response.ok) throw new Error(`The word list request failed with status ${status}`);
			const words = parseWordList(await response.text());
			if (!signal.aborted) set({ status: 'ready', locale, words });
		} catch {
			if (signal.aborted) return;
			outdated = status === 404;
			set({ status: 'error' });
		}
	}

	return {
		subscribe,
		follow(locale) {
			const unsubscribe = locale.subscribe((value) => {
				currentLocale = value;
				void load();
			});
			return () => {
				unsubscribe();
				controller.abort();
			};
		},
		retry() {
			// A new deployment changed the list. The page must get the new URLs and the new code.
			if (outdated) location.reload();
			else void load();
		}
	};
}
