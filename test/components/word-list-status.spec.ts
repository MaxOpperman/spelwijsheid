import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WordListStatus from '$lib/components/WordListStatus.svelte';
import { Locale, locale } from '$lib/stores/locale';

afterEach(() => locale.set(Locale.EN_US));

describe('WordListStatus', () => {
	it('shows the shared loading state during the download', () => {
		render(WordListStatus, { status: 'loading', onretry: () => {} });
		expect(screen.getByRole('status').textContent).toContain('Downloading the word list');
		expect(screen.queryByRole('button')).toBeNull();
	});

	it.each([
		[Locale.EN_US, 'Try again', 'did not download'],
		[Locale.EN_GB, 'Try again', 'did not download'],
		[Locale.NL_NL, 'Probeer opnieuw', 'niet gedownload']
	])('shows an error with a retry action in %s', async (value, action, message) => {
		locale.set(value);
		const onretry = vi.fn();
		render(WordListStatus, { status: 'error', onretry });
		expect(screen.getByRole('alert').textContent).toContain(message);
		await userEvent.setup().click(screen.getByRole('button', { name: action }));
		expect(onretry).toHaveBeenCalledOnce();
	});

	it('shows nothing when the list is ready', () => {
		render(WordListStatus, { status: 'ready', onretry: () => {} });
		expect(screen.queryByRole('status')).toBeNull();
		expect(screen.queryByRole('alert')).toBeNull();
	});
});
