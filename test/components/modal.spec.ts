import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import Modal from '$lib/components/Modal.svelte';
import ModalHarness from './fixtures/ModalHarness.svelte';

const button = (name: string) => screen.getByRole('button', { name });

/** Open the modal with the keyboard, as a visitor without a mouse does. */
async function openModal(actions: string[]) {
	const user = userEvent.setup();
	render(ModalHarness, { actions });
	button('Open').focus();
	await user.keyboard('{Enter}');
	return { user, dialog: screen.getByRole('dialog', { name: 'Result' }) };
}

describe('Modal', () => {
	it('moves the focus to the dialog when it opens', async () => {
		const { dialog } = await openModal(['First', 'Last']);
		expect(dialog.getAttribute('aria-modal')).toBe('true');
		expect(document.activeElement).toBe(dialog);
	});

	it('keeps Tab in the dialog', async () => {
		const { user } = await openModal(['First', 'Middle', 'Last']);
		for (const name of ['First', 'Middle', 'Last', 'First']) {
			await user.tab();
			expect(document.activeElement).toBe(button(name));
		}
	});

	it('keeps Shift+Tab in the dialog', async () => {
		const { user } = await openModal(['First', 'Last']);
		for (const name of ['Last', 'First', 'Last']) {
			await user.tab({ shift: true });
			expect(document.activeElement).toBe(button(name));
		}
	});

	it('keeps the focus on the dialog when it has no controls', async () => {
		const { user, dialog } = await openModal([]);
		await user.tab();
		expect(document.activeElement).toBe(dialog);
		await user.tab({ shift: true });
		expect(document.activeElement).toBe(dialog);
	});

	it('closes with Escape and returns the focus', async () => {
		const { user } = await openModal(['First']);
		await user.tab();
		await user.keyboard('{Escape}');
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(document.activeElement).toBe(button('Open'));
	});

	it('stays open when the visitor clicks the content', async () => {
		const { user } = await openModal([]);
		await user.click(screen.getByText('Content'));
		expect(screen.queryByRole('dialog')).not.toBeNull();
	});

	it('closes when the visitor clicks the backdrop', async () => {
		const { user, dialog } = await openModal([]);
		await user.click(dialog.parentElement!);
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('stays open without a close handler', async () => {
		const user = userEvent.setup();
		render(Modal, { title: 'Result' });
		await user.keyboard('{Escape}');
		expect(screen.queryByRole('dialog', { name: 'Result' })).not.toBeNull();
	});

	it('does not move the focus when the opener is gone', async () => {
		const opener = document.body.appendChild(document.createElement('button'));
		opener.focus();
		const { unmount } = render(Modal, { title: 'Result' });
		opener.remove();
		unmount();
		expect(document.activeElement).toBe(document.body);
	});
});
