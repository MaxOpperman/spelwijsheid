<script lang="ts">
	import { t } from '$lib/i18n';

	interface Props {
		guesses: string[];
		/** The pattern of each submitted guess. See `LetterRow` in `LetterGrid.svelte`. */
		answers: string[];
		/** Whether the current guess is complete, so that the player can submit it */
		submittable: boolean;
		enterLabel: string;
		backLabel: string;
		/** The form action that gets each key when the browser has no JavaScript */
		keyAction?: string;
		/** Receives a letter or `backspace`. */
		onkey: (key: string) => void;
	}

	let { guesses, answers, submittable, enterLabel, backLabel, keyAction, onkey }: Props = $props();

	/** The translation that assistive technology reads for the state of a letter */
	const DESCRIPTIONS = {
		exact: 'wordle.letterCorrect',
		close: 'wordle.letterPresent',
		missing: 'wordle.letterAbsent'
	};

	/** The state of each letter that the player guessed */
	const states = $derived.by(() => {
		const states: Record<string, keyof typeof DESCRIPTIONS> = {};
		answers.forEach((answer, row) => {
			for (const [column, letter] of Array.from(guesses[row]).entries()) {
				if (answer[column] === 'x') {
					states[letter] = 'exact';
				} else if (!states[letter]) {
					states[letter] = answer[column] === 'c' ? 'close' : 'missing';
				}
			}
		});
		return states;
	});

	function press(event: MouseEvent, key: string) {
		event.preventDefault();
		onkey(key);
	}

	/**
	 * Trigger form logic in response to a keydown event, so that
	 * desktop users can use the keyboard to play the game
	 */
	function keydown(event: KeyboardEvent) {
		if (event.metaKey) return;

		if (event.key === 'Enter' && !submittable) return;

		// Do not put the key in a selector: a key such as `"` makes the selector invalid.
		const key = event.key.toLowerCase();
		[...document.querySelectorAll<HTMLElement>('[data-key]')]
			.find((button) => button.dataset.key === key)
			?.dispatchEvent(new MouseEvent('click', { cancelable: true, bubbles: true }));
	}
</script>

<svelte:window onkeydown={keydown} />

<div class="keyboard">
	<button data-key="enter" class:selected={submittable} disabled={!submittable}>
		{enterLabel}
	</button>

	<button
		onclick={(event) => press(event, 'backspace')}
		data-key="backspace"
		formaction={keyAction}
		name={keyAction && 'key'}
		value={keyAction && 'backspace'}
	>
		{backLabel}
	</button>

	{#each ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'] as row (row)}
		<div class="row">
			{#each row as letter (letter)}
				{@const state = states[letter]}
				<button
					onclick={(event) => press(event, letter)}
					data-key={letter}
					class={state}
					disabled={submittable}
					aria-label="{letter} {state ? $t(DESCRIPTIONS[state]) : ''}"
					formaction={keyAction}
					name={keyAction && 'key'}
					value={keyAction && letter}
				>
					{letter}
				</button>
			{/each}
		</div>
	{/each}
</div>

<style>
	.keyboard {
		--gap: 0.2rem;
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--gap);
		height: min(18vh, 10rem);
	}

	.row {
		display: flex;
		justify-content: center;
		gap: 0.2rem;
		flex: 1;
	}

	button,
	button:disabled {
		--size: min(8vw, 4vh, 40px);
		background-color: var(--color-bg-1);
		color: var(--color-text);
		width: var(--size);
		border: 1px solid var(--color-text);
		border-radius: 2px;
		font-size: calc(var(--size) * 0.5);
		margin: 0;
	}

	.selected:not(:focus-visible) {
		outline: 2px solid var(--color-theme-1);
	}

	.keyboard .exact {
		background: var(--color-theme-2);
		color: var(--color-on-primary);
		border-color: var(--color-theme-2);
	}

	.keyboard .missing {
		opacity: 0.75;
	}

	.keyboard .close {
		border: 2px solid var(--color-theme-2);
	}

	.keyboard button:focus {
		background: var(--color-theme-1);
		color: var(--color-on-primary);
	}

	button[data-key='enter'],
	button[data-key='backspace'] {
		position: absolute;
		bottom: 0;
		width: calc(1.5 * var(--size));
		height: calc(1 / 3 * (100% - 2 * var(--gap)));
		text-transform: uppercase;
		font-size: calc(0.3 * var(--size));
		padding-top: calc(0.15 * var(--size));
	}

	button[data-key='enter'] {
		right: calc(50% + 3.5 * var(--size) + 0.8rem);
	}

	button[data-key='backspace'] {
		left: calc(50% + 3.5 * var(--size) + 0.8rem);
	}

	button[data-key='enter']:disabled {
		opacity: 0.5;
	}
</style>
