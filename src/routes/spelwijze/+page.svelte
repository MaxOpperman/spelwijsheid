<script lang="ts">
	import type { PageData } from './$types';
	import GameState from './GameState.svelte';
	import WordListStatus from '$lib/components/WordListStatus.svelte';
	import { onMount } from 'svelte';
	import { locale } from '$lib/stores/locale';
	import { createWordListLoader } from '$lib/stores/wordList';
	import { removeAccents } from '$lib/word-lists';

	let { data }: { data: PageData } = $props();

	const wordList = createWordListLoader(() => data.wordListUrls);

	onMount(() => wordList.follow(locale));
</script>

<svelte:head>
	<title>Spelwijze - Spelwijsheid</title>
</svelte:head>

{#if $wordList.status === 'ready'}
	{#key $wordList.locale}
		<GameState
			wordList={removeAccents($wordList.words, $wordList.locale)}
			locale={$wordList.locale}
		/>
	{/key}
{:else}
	<WordListStatus status={$wordList.status} onretry={wordList.retry} />
{/if}
