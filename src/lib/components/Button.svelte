<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		children?: Snippet;
		variant?: 'primary' | 'secondary' | 'ghost';
		size?: 'small' | 'medium';
		type?: 'button' | 'submit' | 'reset';
		disabled?: boolean;
		ariaLabel?: string;
		onclick?: (event: MouseEvent) => void;
	}

	let {
		children,
		variant = 'primary',
		size = 'medium',
		type = 'button',
		disabled = false,
		ariaLabel,
		onclick
	}: Props = $props();
</script>

<button
	class="button button-{variant} button-{size}"
	{type}
	{disabled}
	aria-label={ariaLabel}
	{onclick}
>
	{#if children}
		{@render children()}
	{/if}
</button>

<style>
	.button {
		border: 1px solid transparent;
		border-radius: var(--radius-control);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
		transition:
			background-color 0.15s ease,
			border-color 0.15s ease;
	}

	.button-medium {
		min-height: var(--control-height);
		padding: calc(var(--space-3) - 1px) calc(var(--space-6) - 1px); /* The border is 1px */
	}

	.button-small {
		padding: var(--space-2) var(--space-4);
		font-size: 0.875rem;
	}

	.button-primary {
		background: var(--color-primary);
		color: var(--color-on-primary);
	}

	.button-primary:hover:not(:disabled) {
		background: var(--color-primary-hover);
	}

	.button-secondary {
		background: var(--color-surface);
		border-color: var(--color-text);
		color: var(--color-text);
	}

	.button-secondary:hover:not(:disabled),
	.button-ghost:hover:not(:disabled) {
		background: var(--color-bg-0);
	}

	.button-ghost {
		background: transparent;
		color: var(--color-text);
	}

	.button:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}
</style>
