<script lang="ts">
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import AppShell from '$lib/components/AppShell.svelte';
	import ConsentBanner from '$lib/components/ConsentBanner.svelte';
	import '$lib/styles/icons.css';
	import '../app.css';
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/i18n';
	import { setDarkModeFromServer } from '$lib/stores/darkMode';
	import { consent, setConsentFromServer, reportDevice } from '$lib/stores/consent';

	let { children } = $props();

	onMount(async () => {
		// Get the preferences and the consent state, also on prerendered pages. The server
		// creates the user and the `uid` cookie only when it must store data.
		try {
			const res = await fetch(`${base}/api/session`);
			if (!res.ok) return;
			const data = await res.json();
			// Without a choice, the theme of the operating system stays.
			if (data.darkMode !== null) setDarkModeFromServer(data.darkMode);
			setConsentFromServer(data);
			if (data.consentAnalytics && get(consent).analytics) {
				reportDevice();
			}

			// Timezone is a functional preference (no analytics consent needed).
			// Persist it once when the server hasn't recorded it or it changed. It is no
			// reason to add a user: a visitor who only reads pages must not get one.
			try {
				const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
				if (data.known && tz && tz !== data.timezone) {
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
	{#if page.status === 429}
		<p class="too-many-requests" role="alert">{$t('common.tooManyRequests')}</p>
	{/if}
	{@render children()}
</AppShell>

<ConsentBanner />

<style>
	.too-many-requests {
		margin: 0 0 1rem;
		color: var(--color-error);
		text-align: center;
	}
</style>
