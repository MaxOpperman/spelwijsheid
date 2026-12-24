import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import SegmentedControl from '$lib/components/SegmentedControl.svelte';

const options = [
	{ value: 4, label: 'Four' },
	{ value: 5, label: 'Five' },
	{ value: 6, label: 'Six', disabled: true },
	{ value: 7, label: 'Seven' }
];
const segment = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

describe('SegmentedControl', () => {
	it('shows the group label and only one selected option', async () => {
		const { rerender } = render(SegmentedControl, { options, value: 5, label: 'Word length' });
		const pressed = () =>
			screen.getAllByRole('button', { pressed: true }).map((button) => button.textContent?.trim());

		expect(screen.queryByRole('group', { name: 'Word length' })).not.toBeNull();
		expect(pressed()).toEqual(['Five']);
		await rerender({ value: 7 });
		expect(pressed()).toEqual(['Seven']);
	});

	it('selects an option with the keyboard and skips a disabled option', async () => {
		const user = userEvent.setup();
		const onchange = vi.fn();
		render(SegmentedControl, { options, value: 5, label: 'Word length', onchange });

		await user.tab();
		expect(document.activeElement).toBe(segment('Four'));
		await user.keyboard('{Enter}');
		await user.tab();
		await user.tab();
		expect(document.activeElement).toBe(segment('Seven'));
		await user.keyboard(' ');
		await user.click(segment('Six'));

		expect(onchange.mock.calls).toEqual([[4], [7]]);
	});

	it('keeps the focus on the option when the selection changes', async () => {
		const { rerender } = render(SegmentedControl, { options, value: 5, label: 'Word length' });
		segment('Four').focus();
		await rerender({ value: 4 });
		expect(document.activeElement).toBe(segment('Four'));
	});

	it('is a set of plain buttons by default', () => {
		render(SegmentedControl, { options, value: 5, label: 'Word length', name: 'length' });
		expect(segment('Four').type).toBe('button');
		expect(segment('Four').name).toBe('');
	});

	it('supplies the form data when it submits, and keeps the visible label as the name', () => {
		render(SegmentedControl, {
			options: [{ value: 4, label: 'Four', formAction: '?/changeLength' }],
			value: 5,
			label: 'Word length',
			name: 'length',
			buttonType: 'submit'
		});
		const button = segment('Four');
		expect(button.type).toBe('submit');
		expect([button.name, button.value]).toEqual(['length', '4']);
		expect(button.getAttribute('formaction')).toBe('?/changeLength');
	});
});
