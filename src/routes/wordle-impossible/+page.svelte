<script lang="ts">
	import type { PageData } from './$types';
	import StatsPanel from './StatsPanel.svelte';
	import LetterGame from '$lib/components/LetterGame.svelte';
	import LetterGrid, { type LetterRow } from '$lib/components/LetterGrid.svelte';
	import LetterKeyboard from '$lib/components/LetterKeyboard.svelte';
	import { t } from '$lib/i18n';

	interface FormData {
		badGuess?: boolean;
	}

	interface Props {
		data: PageData;
		form: FormData | null;
	}
	let { data, form = $bindable() }: Props = $props();

	/** Whether or not the user has won */
	let won = $derived(data.answers.at(-1) === 'x'.repeat(data.wordLength));

	/** Current elapsed time in seconds */
	let elapsedTime = $state(0);

	/** Update elapsed time every 100ms */
	$effect(() => {
		if (!won && data.startTime) {
			const interval = setInterval(() => {
				elapsedTime = (Date.now() - data.startTime) / 1000;
			}, 100);

			return () => clearInterval(interval);
		} else if (won && data.endTime) {
			elapsedTime = (data.endTime - data.startTime) / 1000;
		}
	});

	/** The current guess text */
	let currentGuess = $state('');

	/** Whether the current guess can be submitted */
	let submittable = $derived(currentGuess.length === data.wordLength);

	/**
	 * Get the rows to display (last 6 guesses plus current)
	 */
	const displayRows = $derived.by(() => {
		const rows: LetterRow[] = [];
		const totalGuesses = data.guesses.length;
		const startIndex = Math.max(0, totalGuesses - 6);

		for (let i = startIndex; i < totalGuesses; i++) {
			rows.push({
				guess: data.guesses[i],
				answer: data.answers[i],
				current: false
			});
		}

		// Add current guess row if not won
		if (!won) {
			rows.push({
				guess: currentGuess,
				answer: '',
				current: true
			});
		}

		// Pad to at least 6 rows
		while (rows.length < 6) {
			rows.push({
				guess: '',
				answer: '',
				current: false
			});
		}

		return rows.slice(-6);
	});

	/**
	 * Modify the game state without making a trip to the server
	 */
	function update(key: string) {
		if (key === 'backspace') {
			currentGuess = currentGuess.slice(0, -1);
			if (form?.badGuess) form.badGuess = false;
		} else if (currentGuess.length < data.wordLength) {
			currentGuess += key;
		}
	}

	/**
	 * Format elapsed time
	 */
	function formatTime(seconds: number): string {
		const mins = Math.floor(seconds / 60);
		const secs = (seconds % 60).toFixed(1);
		if (mins > 0) {
			return `${mins}m ${secs}s`;
		}
		return secs + 's';
	}
</script>

<svelte:head>
	<title>Onmogelijke Wordle</title>
	<meta
		name="description"
		content="Onmogelijke Wordle - Het woord verandert om het zo moeilijk mogelijk te maken!"
	/>
</svelte:head>

<h1 class="visually-hidden">Onmogelijke Wordle</h1>

<LetterGame
	wordLength={data.wordLength}
	{won}
	over={won}
	loadingLabel={$t('wordleImpossible.loading')}
	onresponse={() => {
		if (!form?.badGuess) currentGuess = '';
	}}
>
	{#snippet header()}
		<a class="how-to-play" href="/wordle-impossible/how-to-play"
			>{$t('wordleImpossible.howToPlay')}</a
		>

		<div class="header-info">
			<h2 class="mode-title">Impossible Wordle</h2>
			<div class="timer">
				<span class="timer-label">{$t('wordleImpossible.time')}</span>
				<span class="timer-value">{formatTime(elapsedTime)}</span>
			</div>
			<div class="guess-counter">
				<span class="counter-label">{$t('wordleImpossible.guesses')}</span>
				<span class="counter-value">{data.guesses.length}</span>
			</div>
		</div>
	{/snippet}

	{#snippet grid()}
		<LetterGrid rows={displayRows} wordLength={data.wordLength} badGuess={form?.badGuess} />
	{/snippet}

	{#snippet keyboard()}
		<LetterKeyboard
			guesses={data.guesses}
			answers={data.answers}
			{submittable}
			enterLabel="enter"
			backLabel="back"
			onkey={update}
		/>
	{/snippet}

	{#snippet result()}
		{#if data.answer}
			<p>het antwoord was "{data.answer}"</p>
		{/if}

		<StatsPanel stats={data.stats} />
	{/snippet}

	{#snippet restart()}
		je hebt gewonnen in {formatTime((data.endTime! - data.startTime) / 1000)}! opnieuw spelen?
	{/snippet}
</LetterGame>

<style>
	.header-info {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}

	.mode-title {
		font-size: 1.5rem;
		font-weight: bold;
		color: var(--color-theme-1);
		margin: 0;
	}

	.timer,
	.guess-counter {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 1.1rem;
	}

	.timer-label,
	.counter-label {
		color: var(--color-text);
		font-weight: 500;
	}

	.timer-value,
	.counter-value {
		color: var(--color-theme-2);
		font-weight: bold;
		font-size: 1.2rem;
	}
</style>
