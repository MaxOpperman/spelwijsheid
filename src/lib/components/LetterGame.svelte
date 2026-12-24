<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { confetti } from '@neoconfetti/svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { t } from '$lib/i18n';
	import LoadingState from './LoadingState.svelte';
	import SegmentedControl from './SegmentedControl.svelte';

	/**
	 * The page layout of a letter game. The route owns the rules, and supplies the
	 * form actions `enter`, `restart`, and `changeLength`.
	 */
	interface Props {
		wordLength: number;
		won: boolean;
		/** Whether the game ended. The result then replaces the keyboard. */
		over: boolean;
		loadingLabel: string;
		/** Called after the page shows the response to a form action. */
		onresponse?: () => void;
		header: Snippet;
		grid: Snippet;
		keyboard: Snippet;
		result: Snippet;
		restart: Snippet;
	}

	let {
		wordLength,
		won,
		over,
		loadingLabel,
		onresponse,
		header,
		grid,
		keyboard,
		result,
		restart
	}: Props = $props();

	/** Track loading state */
	let isLoading = $state(false);

	/** Whether the user prefers reduced motion */
	const reducedMotion = new MediaQuery('(prefers-reduced-motion: reduce)');
</script>

<form
	method="post"
	action="?/enter"
	use:enhance={() => {
		isLoading = true;
		// prevent default callback from resetting the form
		return ({ result, update }) => {
			const updated = update({ reset: false });
			// A failure does not reload the data. If the game ended in a different tab, get its result.
			const gameOver = result.type === 'failure' && result.data?.gameOver;
			(gameOver ? updated.then(invalidateAll) : updated).finally(() => {
				onresponse?.();
				isLoading = false;
			});
		};
	}}
>
	{@render header()}

	<div class="header-controls">
		<SegmentedControl
			label={$t('common.wordLength')}
			name="length"
			buttonType="submit"
			value={wordLength}
			options={[4, 5, 6, 7].map((length) => ({
				value: length,
				label: String(length),
				disabled: wordLength === length,
				formAction: '?/changeLength'
			}))}
		/>

		{#if isLoading}
			<div class="loading-indicator">
				<LoadingState label={loadingLabel} compact />
			</div>
		{/if}
	</div>

	{@render grid()}

	<div class="controls">
		{#if over}
			{@render result()}

			<button class="restart" formaction="?/restart">
				{@render restart()}
			</button>
		{:else}
			{@render keyboard()}
		{/if}
	</div>
</form>

{#if won}
	<div
		style="position: absolute; left: 50%; top: 30%"
		use:confetti={{
			particleCount: reducedMotion.current ? 0 : undefined,
			force: 0.7,
			stageWidth: window.innerWidth,
			stageHeight: window.innerHeight,
			colors: ['#ff3e00', '#40b3ff', '#676778']
		}}
	></div>
{/if}

<style>
	form {
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-start;
		gap: 1rem;
		flex: 1;
		padding: 2rem 0;
		overflow-y: auto;
	}

	.header-controls,
	.controls {
		justify-content: center;
		width: 100%;
		/* The width of a grid with five letters */
		max-width: min(100vw, 40vh, 380px);
	}

	.header-controls {
		display: flex;
		align-items: center;
		gap: 1rem;
		position: relative;
	}

	.controls {
		text-align: center;
	}

	/* keep the loading indicator visually right-aligned while the selector is centered */
	.loading-indicator {
		position: absolute;
		right: 0;
		top: 50%;
		transform: translateY(-50%);
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.restart {
		width: 100%;
		padding: 1rem;
		background: var(--color-surface);
		color: var(--color-text);
		border-radius: 2px;
		border: none;
	}

	.restart:not(:focus-visible) {
		outline: 2px solid var(--color-theme-1);
	}

	.restart:focus,
	.restart:hover {
		background: var(--color-theme-1);
		color: var(--color-on-primary);
	}
</style>
