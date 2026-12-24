import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import Button from '$lib/components/Button.svelte';
import Input from '$lib/components/Input.svelte';
import LoadingState from '$lib/components/LoadingState.svelte';
import Panel from '$lib/components/Panel.svelte';
import ProgressBar from '$lib/components/ProgressBar.svelte';
import StatsPanel from '$lib/components/StatsPanel.svelte';

const text = (value: string) => createRawSnippet(() => ({ render: () => `<span>${value}</span>` }));

describe('Button', () => {
	it('is a primary button of medium size that does not submit', () => {
		render(Button, { children: text('Save') });
		const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
		expect(button.type).toBe('button');
		expect(button.classList.contains('button-primary')).toBe(true);
		expect(button.classList.contains('button-medium')).toBe(true);
	});

	it('calls the action with the mouse and the keyboard', async () => {
		const user = userEvent.setup();
		const onclick = vi.fn();
		render(Button, { children: text('Save'), onclick });
		await user.click(screen.getByRole('button'));
		await user.keyboard('{Enter}');
		await user.keyboard(' ');
		expect(onclick).toHaveBeenCalledTimes(3);
	});

	it('does not call the action when it is disabled', async () => {
		const user = userEvent.setup();
		const onclick = vi.fn();
		render(Button, { children: text('Save'), onclick, disabled: true });
		await user.click(screen.getByRole('button'));
		await user.tab();
		expect(document.activeElement).toBe(document.body);
		expect(onclick).not.toHaveBeenCalled();
	});

	it('uses the variant, size, type, and accessible name of the caller', () => {
		render(Button, { variant: 'secondary', size: 'small', type: 'submit', ariaLabel: 'Send' });
		const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Send' });
		expect(button.type).toBe('submit');
		expect(button.classList.contains('button-secondary')).toBe(true);
		expect(button.classList.contains('button-small')).toBe(true);
	});
});

describe('Input', () => {
	it('connects the visible label and accepts text', async () => {
		const user = userEvent.setup();
		const oninput = vi.fn();
		const onkeydown = vi.fn();
		render(Input, { label: 'Word', ariaLabel: 'Not used', oninput, onkeydown });
		const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Word' });
		await user.type(input, 'tea');
		expect(input.value).toBe('tea');
		expect(oninput).toHaveBeenCalledTimes(3);
		expect(onkeydown).toHaveBeenCalledTimes(3);
		expect(input.hasAttribute('aria-invalid')).toBe(false);
	});

	it('uses the accessible name when there is no visible label', () => {
		render(Input, { ariaLabel: 'Word', placeholder: 'Type a word' });
		expect(screen.getByRole('textbox', { name: 'Word' }).getAttribute('placeholder')).toBe(
			'Type a word'
		);
	});

	it('refuses text when it is disabled', async () => {
		const user = userEvent.setup();
		render(Input, { label: 'Word', value: 'tea', disabled: true });
		const input = screen.getByRole<HTMLInputElement>('textbox');
		await user.type(input, 's');
		expect(input.disabled).toBe(true);
		expect(input.value).toBe('tea');
	});

	it('connects the error message, and removes it after a correction', async () => {
		const { rerender } = render(Input, { label: 'Word', error: 'Not in the list' });
		const input = screen.getByRole('textbox');
		const message = screen.getByRole('alert');
		expect(message.textContent).toBe('Not in the list');
		expect(input.getAttribute('aria-invalid')).toBe('true');
		expect(input.getAttribute('aria-describedby')).toBe(message.id);

		await rerender({ error: undefined });
		expect(screen.queryByRole('alert')).toBeNull();
		expect(input.hasAttribute('aria-describedby')).toBe(false);
	});
});

describe('LoadingState', () => {
	it('announces the label and the detail', () => {
		render(LoadingState, { label: 'Loading', detail: 'One moment' });
		const status = screen.getByRole('status');
		expect(status.textContent).toMatch(/Loading\s*One moment/);
		expect(status.classList.contains('compact')).toBe(false);
	});

	it('has a compact presentation without a detail', () => {
		const { container } = render(LoadingState, { label: 'Loading', compact: true });
		expect(screen.getByRole('status').classList.contains('compact')).toBe(true);
		expect(container.querySelector('p')).toBeNull();
	});
});

describe('ProgressBar', () => {
	it.each([
		[40, '40'],
		[-5, '0'],
		[120, '100']
	])('shows the value %i as %s', (value, expected) => {
		render(ProgressBar, { value, label: 'Voortgang' });
		const bar = screen.getByRole('progressbar', { name: 'Voortgang' });
		expect(bar.getAttribute('aria-valuenow')).toBe(expected);
		expect((bar.firstElementChild as HTMLElement).style.width).toBe(`${expected}%`);
	});
});

describe('Panel', () => {
	it('shows its content and the class of the caller', () => {
		const { container } = render(Panel, { children: text('Content'), class: 'wide' });
		expect(screen.queryByText('Content')).not.toBeNull();
		expect(container.querySelector('section.panel.wide')).not.toBeNull();
	});

	it('can be empty', () => {
		const { container } = render(Panel);
		expect(container.querySelector('section')?.textContent?.trim()).toBe('');
	});
});

describe('StatsPanel', () => {
	const metrics = [{ label: 'Played', value: 3 }];
	const widths = (container: HTMLElement) =>
		[...container.querySelectorAll<HTMLElement>('.distribution-bar')].map((bar) => bar.style.width);

	it('shows the metrics, the current value, and the distribution', () => {
		const { container } = render(StatsPanel, {
			title: 'Statistics',
			metrics,
			current: { label: 'Your time', value: '0:42' },
			distributionTitle: 'Guesses',
			distribution: [
				{ label: '1', value: 0 },
				{ label: '2', value: 1 },
				{ label: '3', value: 100 }
			]
		});
		for (const value of ['Statistics', 'Played', 'Your time', '0:42', 'Guesses']) {
			expect(screen.queryByText(value)).not.toBeNull();
		}
		// A small value keeps a visible bar.
		expect(widths(container)).toEqual(['0%', '7%', '100%']);
	});

	it('shows empty bars when all values are zero', () => {
		const { container } = render(StatsPanel, {
			title: 'Statistics',
			metrics,
			distribution: [{ label: '1', value: 0 }]
		});
		expect(widths(container)).toEqual(['0%']);
		expect(container.querySelector('h4')).toBeNull();
	});

	it('shows the content of the caller when the distribution is empty', () => {
		render(StatsPanel, { title: 'Statistics', metrics, distribution: [], children: text('More') });
		expect(screen.queryByText('More')).not.toBeNull();
	});

	it('can show only the metrics', () => {
		const { container } = render(StatsPanel, { title: 'Statistics', metrics });
		expect(container.querySelector('.current-value, .distribution')).toBeNull();
	});
});
