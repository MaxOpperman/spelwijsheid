<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { base } from '$app/paths';
	import Button from '$lib/components/Button.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import { t } from '$lib/i18n';
	import { consent, saveConsent } from '$lib/stores/consent';
	import { deleteAllData } from '$lib/utils/delete-data';

	interface Props {
		/** The consent that the server has for this visitor. */
		analytics: boolean;
	}

	let { analytics }: Props = $props();

	// The visitor can also use the banner while this page is open.
	let allowed = $derived($consent.decided ? $consent.analytics : analytics);
	let busy = $state(false);
	let confirmDelete = $state(false);
	let message = $state<'saved' | 'error' | null>(null);

	async function changeConsent(): Promise<void> {
		busy = true;
		message = null;
		const saved = await saveConsent(!allowed);
		if (saved) await invalidateAll();
		message = saved ? 'saved' : 'error';
		busy = false;
	}

	async function deleteData(): Promise<void> {
		busy = true;
		message = null;
		if (await deleteAllData()) {
			// A full page load removes all state in memory and starts a new session.
			window.location.assign(`${base}/`);
			return;
		}
		confirmDelete = false;
		message = 'error';
		busy = false;
	}
</script>

<section class="privacy" aria-labelledby="privacy-title">
	<h2 id="privacy-title">{$t('privacy.title')}</h2>
	<p>{allowed ? $t('privacy.allowed') : $t('privacy.notAllowed')}</p>
	<div class="actions">
		<Button variant="secondary" disabled={busy} onclick={changeConsent}>
			{allowed ? $t('privacy.withdraw') : $t('privacy.allow')}
		</Button>
		<Button variant="secondary" disabled={busy} onclick={() => (confirmDelete = true)}>
			{$t('privacy.delete')}
		</Button>
	</div>
	<p class="message" role="status">{message ? $t(`privacy.${message}`) : ''}</p>
</section>

{#if confirmDelete}
	<Modal title={$t('privacy.deleteTitle')} onclose={() => (confirmDelete = false)}>
		<p>{$t('privacy.deleteWarning')}</p>
		<div class="actions confirm">
			<Button variant="secondary" onclick={() => (confirmDelete = false)}>
				{$t('privacy.cancel')}
			</Button>
			<Button disabled={busy} onclick={deleteData}>{$t('privacy.deleteConfirm')}</Button>
		</div>
	</Modal>
{/if}

<style>
	.privacy {
		margin-bottom: 1rem;
		padding: 0.85rem 1rem;
		background: var(--color-surface);
		border: 1px solid var(--color-primary-light);
		border-radius: var(--radius-panel);
	}

	h2 {
		margin: 0 0 0.6rem;
		font-size: 1.35rem;
	}

	p {
		margin: 0 0 var(--space-3);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.confirm {
		justify-content: center;
	}

	.message {
		margin: 0;
	}

	.message:not(:empty) {
		margin-top: var(--space-3);
	}
</style>
