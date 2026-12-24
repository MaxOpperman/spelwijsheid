import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DarkModeToggle from '$lib/components/DarkModeToggle.svelte';
import LangDropdown from '$lib/components/LangDropdown.svelte';
import { darkMode } from '$lib/stores/darkMode';
import { Locale, locale } from '$lib/stores/locale';
import Header from '../../src/routes/Header.svelte';

beforeEach(() => {
	// The stores save each preference on the server.
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('{}'))
	);
	locale.set(Locale.EN_US);
	darkMode.set(false);
});

describe('DarkModeToggle', () => {
	it.each(['{Enter}', ' '])('changes the theme with the key "%s"', async (key) => {
		const user = userEvent.setup();
		render(DarkModeToggle);
		const toggle = screen.getByRole('button', { name: 'Toggle dark mode' });

		await user.tab();
		expect(document.activeElement).toBe(toggle);
		expect(toggle.getAttribute('aria-pressed')).toBe('false');

		await user.keyboard(key);
		expect(toggle.getAttribute('aria-pressed')).toBe('true');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
		expect(document.activeElement).toBe(toggle);

		await user.keyboard(key);
		expect(toggle.getAttribute('aria-pressed')).toBe('false');
		expect(document.documentElement.classList.contains('dark')).toBe(false);
	});
});

describe('LangDropdown', () => {
	const trigger = () => screen.getByRole('button', { name: 'Select language' });
	const item = (name: string) => screen.getByRole('menuitemradio', { name });
	const isOpen = () => screen.queryByRole('menu') !== null;

	function setup() {
		const user = userEvent.setup();
		render(LangDropdown);
		trigger().focus();
		return user;
	}

	it('opens on the current language and shows its state', async () => {
		locale.set(Locale.NL_NL);
		const user = userEvent.setup();
		render(LangDropdown);
		const button = screen.getByRole('button');
		expect(button.getAttribute('aria-expanded')).toBe('false');

		await user.click(button);

		expect(button.getAttribute('aria-expanded')).toBe('true');
		expect(document.activeElement).toBe(item('Nederlands'));
		expect(item('Nederlands').getAttribute('aria-checked')).toBe('true');
		expect(item('English (US)').getAttribute('aria-checked')).toBe('false');
	});

	it.each([
		['{ArrowDown}', 'English (US)'],
		['{ArrowUp}', 'Nederlands'],
		['{Enter}', 'English (US)']
	])('opens with %s and moves the focus to %s', async (key, name) => {
		const user = setup();
		await user.keyboard(key);
		expect(document.activeElement).toBe(item(name));
	});

	it('moves between the languages with the arrow, Home, and End keys', async () => {
		const user = setup();
		await user.keyboard('{Enter}');
		for (const [key, name] of [
			['{ArrowDown}', 'English (UK)'],
			['{ArrowDown}', 'Nederlands'],
			['{ArrowDown}', 'English (US)'],
			['{ArrowUp}', 'Nederlands'],
			['{Home}', 'English (US)'],
			['{End}', 'Nederlands']
		]) {
			await user.keyboard(key);
			expect(document.activeElement).toBe(item(name));
		}
	});

	it('selects a language and returns the focus', async () => {
		const user = setup();
		await user.keyboard('{Enter}{ArrowDown}{Enter}');
		expect(get(locale)).toBe(Locale.EN_GB);
		expect(isOpen()).toBe(false);
		expect(document.activeElement).toBe(trigger());
	});

	it('closes with Escape, keeps the language, and returns the focus', async () => {
		const user = setup();
		await user.keyboard('{ArrowUp}{Escape}');
		expect(get(locale)).toBe(Locale.EN_US);
		expect(isOpen()).toBe(false);
		expect(document.activeElement).toBe(trigger());
	});

	it('closes with Escape when the focus is on the trigger', async () => {
		const user = setup();
		await user.keyboard('{Enter}');
		trigger().focus();
		await user.keyboard('{Escape}');
		expect(isOpen()).toBe(false);
		expect(document.activeElement).toBe(trigger());
	});

	it('closes with Tab', async () => {
		const user = setup();
		await user.keyboard('{Enter}');
		await user.tab();
		expect(isOpen()).toBe(false);
	});

	it('closes with a second click and with a click on the backdrop', async () => {
		const user = setup();
		await user.click(trigger());
		await user.click(trigger());
		expect(isOpen()).toBe(false);

		await user.click(trigger());
		await user.click(screen.getByRole('menu').previousElementSibling!);
		expect(isOpen()).toBe(false);
	});
});

describe('Header', () => {
	const toggle = (name: string) => screen.getByRole('button', { name });
	const expanded = (name: string) => toggle(name).getAttribute('aria-expanded');

	it.each(['Games', 'Solvers'])(
		'opens and closes the %s submenu with the keyboard',
		async (name) => {
			const user = userEvent.setup();
			render(Header);
			toggle(name).focus();
			await user.keyboard('{Enter}');
			expect(expanded(name)).toBe('true');
			await user.keyboard(' ');
			expect(expanded(name)).toBe('false');
		}
	);

	it.each([
		['Games', 'Wordle'],
		['Solvers', 'Wordle Solver']
	])('closes the %s submenu with Escape and returns the focus', async (name, link) => {
		const user = userEvent.setup();
		render(Header);
		await user.click(toggle(name));
		screen.getByRole('link', { name: link }).focus();
		await user.keyboard('{Escape}');
		expect(expanded(name)).toBe('false');
		expect(document.activeElement).toBe(toggle(name));
	});

	it('returns the focus to the submenu that has the focus when both are open', async () => {
		const user = userEvent.setup();
		render(Header);
		await user.click(toggle('Games'));
		await user.click(toggle('Solvers'));
		await user.keyboard('{Escape}');
		expect([expanded('Games'), expanded('Solvers')]).toEqual(['false', 'false']);
		expect(document.activeElement).toBe(toggle('Solvers'));

		await user.click(toggle('Solvers'));
		await user.click(toggle('Games'));
		await user.keyboard('{Escape}');
		expect(document.activeElement).toBe(toggle('Games'));
	});

	it('closes the submenu first, and then the mobile menu, with Escape', async () => {
		const user = userEvent.setup();
		render(Header);
		await user.click(toggle('Toggle menu'));
		await user.click(toggle('Games'));

		await user.keyboard('{Escape}');
		expect(expanded('Games')).toBe('false');
		expect(expanded('Toggle menu')).toBe('true');
		expect(document.activeElement).toBe(toggle('Games'));

		await user.keyboard('{Escape}');
		expect(expanded('Toggle menu')).toBe('false');
		expect(document.activeElement).toBe(toggle('Toggle menu'));
	});

	it('ignores Escape when no menu is open, and other keys', async () => {
		const user = userEvent.setup();
		render(Header);
		toggle('Solvers').focus();
		await user.keyboard('{Escape}');
		expect(document.activeElement).toBe(toggle('Solvers'));
		await user.keyboard('{Enter}a');
		expect(expanded('Solvers')).toBe('true');
	});

	it('closes all menus after navigation', async () => {
		const user = userEvent.setup();
		render(Header);
		await user.click(toggle('Toggle menu'));
		await user.click(toggle('Games'));
		const link = screen.getByRole('link', { name: 'Wordle' });
		// jsdom cannot navigate.
		link.addEventListener('click', (event) => event.preventDefault());
		await user.click(link);
		expect(expanded('Games')).toBe('false');
		expect(expanded('Toggle menu')).toBe('false');
	});
});

describe('Fixed labels', () => {
	it.each([
		[Locale.EN_US, 'Toggle dark mode', 'Toggle menu'],
		[Locale.EN_GB, 'Toggle dark mode', 'Toggle menu'],
		[Locale.NL_NL, 'Donkere modus in- of uitschakelen', 'Menu openen of sluiten']
	])('use the language of the locale %s', (value, themeLabel, menuLabel) => {
		locale.set(value);
		render(Header);
		expect(screen.getByRole('button', { name: themeLabel }).title).toBe(themeLabel);
		expect(screen.getByRole('button', { name: menuLabel })).toBeDefined();
	});
});
