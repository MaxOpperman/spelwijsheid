import { browser } from '$app/environment';
import { get, writable } from 'svelte/store';
import { postJsonBestEffort } from '$lib/utils/client-sync';

export interface ConsentState {
	/** Whether the user has made an explicit choice yet. */
	decided: boolean;
	functional: boolean;
	analytics: boolean;
}

const initial: ConsentState = { decided: false, functional: true, analytics: false };

export const consent = writable<ConsentState>(initial);

/**
 * Apply server-provided consent state (from the /api/session bootstrap).
 *
 * The response can be older than a choice that the visitor made after the page
 * load. The choice then stays. The app stores the choice again if the server has
 * a different state, because the response can also start a new session.
 */
export function setConsentFromServer(state: {
	consentDecided: boolean;
	consentFunctional: boolean;
	consentAnalytics: boolean;
}): void {
	const { decided, analytics } = get(consent);
	if (decided) {
		if (!state.consentDecided || state.consentAnalytics !== analytics) {
			void saveConsent(analytics);
		}
		return;
	}
	consent.set({
		decided: state.consentDecided,
		functional: state.consentFunctional,
		analytics: state.consentAnalytics
	});
}

/**
 * Persist a consent decision to the server and update the store. If the server
 * does not store the decision, the store gets its previous state again and the
 * result is false.
 */
export async function saveConsent(analytics: boolean): Promise<boolean> {
	const previous = get(consent);
	const next: ConsentState = { decided: true, functional: true, analytics };
	consent.set(next);
	if (!(await postJsonBestEffort('/api/consent', { functional: true, analytics }))) {
		// Keep a newer choice that the visitor made during the request.
		if (get(consent) === next) consent.set(previous);
		return false;
	}

	if (analytics) await reportDevice();
	return true;
}

/** Send screen/viewport size to the server (only stored with analytics consent). */
export async function reportDevice(): Promise<void> {
	if (!browser) return;
	const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
	const nav = navigator as typeof navigator & {
		deviceMemory?: number;
		connection?: { type?: string; effectiveType?: string; downlink?: number };
	};
	await postJsonBestEffort('/api/device', {
		screenW: window.screen?.width,
		screenH: window.screen?.height,
		viewportW: window.innerWidth,
		viewportH: window.innerHeight,
		dpr: window.devicePixelRatio,
		colorScheme: prefersDark ? 'dark' : 'light',
		colorDepth: window.screen?.colorDepth,
		pointerCoarse: window.matchMedia?.('(pointer: coarse)').matches,
		hoverNone: window.matchMedia?.('(hover: none)').matches,
		cpuCores: nav.hardwareConcurrency,
		deviceMemory: nav.deviceMemory,
		connectionType: nav.connection?.type,
		connectionEffectiveType: nav.connection?.effectiveType,
		connectionDownlink: nav.connection?.downlink
	});
}
