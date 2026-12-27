<script lang="ts" module>
	export interface LetterRow {
		guess: string;
		/**
		 * One character for each letter of a submitted guess: `x` is correct, `c` is in
		 * a different position, and `_` is absent. Other rows have an empty string.
		 */
		answer: string;
		/** Whether this row shows the next guess. The form sends its letters. */
		current: boolean;
	}
</script>

<script lang="ts">
	import { t } from '$lib/i18n';

	interface Props {
		rows: LetterRow[];
		wordLength: number;
		badGuess?: boolean;
	}

	let { rows, wordLength, badGuess = false }: Props = $props();
</script>

<div class="grid" class:bad-guess={badGuess} style="--word-length: {wordLength}">
	{#each rows as { guess, answer, current }, index (index)}
		<h2 class="visually-hidden">{$t('wordle.row', { n: index + 1 })}</h2>
		<div class="row" class:current>
			{#each Array.from(Array(wordLength).keys()) as column (column)}
				{@const value = guess[column] ?? ''}
				{@const selected = current && column === guess.length}
				{@const exact = answer[column] === 'x'}
				{@const close = answer[column] === 'c'}
				{@const missing = answer[column] === '_'}
				<div class="letter" class:exact class:close class:missing class:selected>
					{value}
					<span class="visually-hidden">
						{#if exact}
							({$t('wordle.letterCorrect')})
						{:else if close}
							({$t('wordle.letterPresent')})
						{:else if missing}
							({$t('wordle.letterAbsent')})
						{:else}
							{$t('wordle.letterEmpty')}
						{/if}
					</span>
					{#if current}
						<input name="guess" type="hidden" {value} />
					{/if}
				</div>
			{/each}
		</div>
	{/each}
</div>

<style>
	.grid {
		--width: min(100vw, calc(var(--word-length) * 8vh), calc(var(--word-length) * 76px));
		max-width: var(--width);
		align-self: center;
		justify-self: center;
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		justify-content: flex-start;
	}

	.row {
		display: grid;
		grid-template-columns: repeat(var(--word-length), 1fr);
		grid-gap: 0.2rem;
		margin: 0 0 0.2rem 0;
	}

	@media (prefers-reduced-motion: no-preference) {
		.bad-guess .row.current {
			animation: wiggle 0.5s;
		}
	}

	.row.current {
		filter: drop-shadow(3px 3px 10px var(--color-theme-2));
	}

	.letter {
		aspect-ratio: 1;
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		text-align: center;
		box-sizing: border-box;
		text-transform: lowercase;
		border: 1px solid var(--color-text);
		font-size: calc(0.08 * var(--width));
		border-radius: 2px;
		background: var(--color-bg-1);
		margin: 0;
		color: var(--color-text);
	}

	.letter.missing {
		background: var(--color-bg-0);
		color: var(--color-text);
		opacity: 0.75;
	}

	.letter.exact {
		background: var(--color-theme-2);
		color: var(--color-on-primary);
		border-color: var(--color-theme-2);
	}

	.letter.close {
		border: 2px solid var(--color-theme-2);
	}

	.letter.selected {
		outline: 2px solid var(--color-theme-1);
	}

	@keyframes wiggle {
		0% {
			transform: translateX(0);
		}
		10% {
			transform: translateX(-2px);
		}
		20% {
			transform: translateX(2px);
		}
		30% {
			transform: translateX(-2px);
		}
		40% {
			transform: translateX(2px);
		}
		50% {
			transform: translateX(0);
		}
	}
</style>
