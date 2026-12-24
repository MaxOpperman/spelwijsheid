import { browser } from '$app/environment';
import { get, writable } from 'svelte/store';
import { postJsonBestEffort, setCookie } from '$lib/utils/client-sync';

// The theme has already been applied to <html> before paint by the inline
// script in app.html (reading the `theme` cookie). Initialise the store from
// the actual applied class so client and server agree.
const initialDark = browser ? document.documentElement.classList.contains('dark') : false;

export const darkMode = writable<boolean>(initialDark);

/** True after the visitor changes the theme in this page load. */
let chosen = false;

/**
 * Persist the preference to the server (source of truth) and update the readable
 * theme cookie for instant, flash-free subsequent loads.
 */
function persist(isDark: boolean): void {
	setCookie('theme', isDark ? 'dark' : 'light', 34_560_000);
	postJsonBestEffort('/api/preferences', { darkMode: isDark });
}

if (browser) {
	let first = true;
	darkMode.subscribe((isDark) => {
		if (isDark) {
			document.documentElement.classList.add('dark');
		} else {
			document.documentElement.classList.remove('dark');
		}

		// Don't persist the initial value (it already reflects the server state).
		if (first) {
			first = false;
			return;
		}

		persist(isDark);
	});
}

/**
 * Apply the theme of the /api/session response. The response can be older than a
 * choice that the visitor made after the page load. That choice stays, and the
 * app stores it again.
 */
export function setDarkModeFromServer(serverDark: boolean): void {
	const current = get(darkMode);
	// Only update if the server disagrees, to avoid a redundant write-back.
	if (current === serverDark) return;
	if (chosen) persist(current);
	else darkMode.set(serverDark);
}

export function toggleDarkMode() {
	chosen = true;
	darkMode.update((n) => !n);
}
