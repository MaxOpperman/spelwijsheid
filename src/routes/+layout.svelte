<script lang="ts">
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import AppShell from '$lib/components/AppShell.svelte';
	import ConsentBanner from '$lib/components/ConsentBanner.svelte';
	import '$lib/styles/icons.css';
	import '../app.css';
	import { base } from '$app/paths';
	import { setDarkModeFromServer } from '$lib/stores/darkMode';
	import { consent, setConsentFromServer, reportDevice } from '$lib/stores/consent';

	let { children } = $props();

	onMount(async () => {
		// Bootstrap the server-side session (creates the persistent `uid` cookie
		// even on prerendered pages) and sync preferences/consent state.
		try {
			const res = await fetch(`${base}/api/session`);
			if (!res.ok) return;
			const data = await res.json();
			setDarkModeFromServer(data.darkMode === true);
			setConsentFromServer(data);
			if (data.consentAnalytics && get(consent).analytics) {
				reportDevice();
			}

			// Timezone is a functional preference (no analytics consent needed).
			// Persist it once when the server hasn't recorded it or it changed.
			try {
				const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
				if (tz && tz !== data.timezone) {
					fetch(`${base}/api/preferences`, {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ timezone: tz })
					}).catch(() => {
						/* best-effort */
					});
				}
			} catch {
				/* Intl unavailable — ignore */
			}
		} catch {
			/* offline / best-effort */
		} finally {
			// The e2e tests wait for this signal before their first action.
			document.documentElement.dataset.appReady = 'true';
		}
	});
</script>

<AppShell>
	{@render children()}
</AppShell>

<ConsentBanner />
