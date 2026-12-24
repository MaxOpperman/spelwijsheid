<script lang="ts">
	import type { PageData } from './$types';
	import StatsPanel from './StatsPanel.svelte';
	import LetterGame from '$lib/components/LetterGame.svelte';
	import LetterGrid from '$lib/components/LetterGrid.svelte';
	import LetterKeyboard from '$lib/components/LetterKeyboard.svelte';
	import { t } from '$lib/i18n';
	import { locale } from '$lib/stores/locale';
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';

	interface FormData {
		badGuess?: boolean;
	}

	interface Props {
		data: PageData;
		form: FormData | null;
	}
	let { data, form = $bindable() }: Props = $props();

	/** Reload page data whenever the locale changes so the correct word list and game state are used */
	onMount(() => {
		let initialised = false;
		const unsubscribe = locale.subscribe(() => {
			if (!initialised) {
				initialised = true;
				return;
			}
			invalidateAll();
		});
		return unsubscribe;
	});

	/** Whether or not the user has won */
	let won = $derived(data.answers.at(-1) === 'x'.repeat(data.wordLength));

	/** The index of the current guess */
	let i = $derived(won ? -1 : data.answers.length);

	/** The current guess */
	let currentGuess = $derived(data.guesses[i] || '');

	/** Whether the current guess can be submitted */
	let submittable = $derived(currentGuess.length === data.wordLength);

	/** Whether the current answer uses the Unicode digraph ĳ */
	let answerUsesDigraph = $derived(data.answerUsesDigraph);

	/** The rows of the grid. The server gives one guess for each row. */
	const rows = $derived(
		data.guesses.map((guess, row) => ({
			guess: row === i ? currentGuess : guess,
			answer: data.answers[row] ?? '',
			current: row === i
		}))
	);

	/**
	 * Modify the game state without making a trip to the server,
	 * if client-side JavaScript is enabled
	 */
	function update(key: string) {
		if (key === 'backspace') {
			// If the answer uses the digraph, treat ĳ as a single backspace target
			if (answerUsesDigraph && currentGuess.slice(-1) === 'ĳ') {
				currentGuess = currentGuess.slice(0, -1) + 'i';
			} else {
				currentGuess = currentGuess.slice(0, -1);
			}
			if (form?.badGuess) form.badGuess = false;
		} else if (currentGuess.length < data.wordLength) {
			// Special case for Dutch ĳ digraph: only convert if the answer actually uses the digraph
			if (answerUsesDigraph && currentGuess.slice(-1) === 'i' && key === 'j') {
				currentGuess = currentGuess.slice(0, -1) + 'ĳ';
			} else {
				currentGuess += key;
			}
		} else if (
			currentGuess.length === data.wordLength &&
			currentGuess.slice(-1) === 'i' &&
			key === 'j'
		) {
			// Only applies to Dutch: merge trailing 'i'+'j' into the ĳ digraph.
			// For English (answerUsesDigraph = false) the word is already full — no-op.
			if (answerUsesDigraph) {
				currentGuess = currentGuess.slice(0, -1) + 'ĳ';
			}
		}
	}
</script>

<svelte:head>
	<title>Wordle</title>
	<meta name="description" content="Nederlandse Wordle" />
</svelte:head>

<h1 class="visually-hidden">Wordle</h1>

<LetterGame
	wordLength={data.wordLength}
	{won}
	over={won || data.answers.length >= 6}
	loadingLabel={$t('common.loading')}
>
	{#snippet header()}
		<a class="how-to-play" href="/wordle/how-to-play">{$t('wordle.howToPlay')}</a>
	{/snippet}

	{#snippet grid()}
		<LetterGrid {rows} wordLength={data.wordLength} badGuess={form?.badGuess} />
	{/snippet}

	{#snippet keyboard()}
		<LetterKeyboard
			guesses={data.guesses}
			answers={data.answers}
			{submittable}
			enterLabel={$t('wordle.enter')}
			backLabel={$t('wordle.back')}
			keyAction="?/update"
			onkey={update}
		/>
	{/snippet}

	{#snippet result()}
		{#if !won && data.answer}
			<p>{$t('wordle.theAnswerWas', { answer: data.answer })}</p>
		{/if}

		<StatsPanel stats={data.stats} />
	{/snippet}

	{#snippet restart()}
		{won ? $t('wordle.youWon') : $t('wordle.gameOver')}
		{$t('wordle.playAgain')}
	{/snippet}
</LetterGame>
