<script lang="ts">
	import { t } from '$lib/i18n';
	import type { WordListState } from '$lib/stores/wordList';
	import Button from './Button.svelte';
	import LoadingState from './LoadingState.svelte';

	interface Props {
		status: WordListState['status'];
		onretry: () => void;
	}

	let { status, onretry }: Props = $props();
</script>

{#if status === 'loading'}
	<LoadingState label={$t('common.loading')} detail={$t('wordList.loading')} />
{:else if status === 'error'}
	<div class="error" role="alert">
		<p>{$t('wordList.error')}</p>
		<Button onclick={onretry}>{$t('common.retry')}</Button>
	</div>
{/if}

<style>
	.error {
		display: grid;
		justify-items: center;
		gap: 0.75rem;
		padding: var(--space-panel);
		text-align: center;
	}

	.error p {
		margin: 0;
		color: var(--color-text);
	}
</style>
