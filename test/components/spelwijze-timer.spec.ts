import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GameState from '../../src/routes/spelwijze/GameState.svelte';

const NOW = 1_790_000_000_500;
const WORDS = ['aren', 'nest', 'rest', 'star', 'taster'];
const SAVED = {
	gameId: '1',
	chars: ['a', 'e', 'n', 'r', 't', 's'],
	foundWords: [],
	gameStarted: false,
	gameComplete: false,
	gamePaused: false,
	score: 0,
	timeStarted: null as number | null,
	pausedTime: 0,
	pauseStartTime: null as number | null,
	elapsedTime: 0
};

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

async function openGame(state: Partial<typeof SAVED> = {}) {
	vi.stubGlobal('fetch', async () => Response.json({ state: { ...SAVED, ...state } }));
	const { container } = render(GameState, { wordList: WORDS });
	await vi.advanceTimersByTimeAsync(0);
	await tick();
	return () => container.textContent?.match(/-?\d+:-?\d+/)?.[0];
}

const wait = async (seconds: number) => {
	await vi.advanceTimersByTimeAsync(seconds * 1000);
	await tick();
};

describe('Spelwijze timer', () => {
	it('starts at 0:00 after a long time on the welcome screen', async () => {
		const time = await openGame();
		await wait(65.2);
		await fireEvent.click(screen.getByRole('button', { name: /start/i }));
		expect(time()).toBe('0:00');
		await wait(2);
		expect(time()).toBe('0:02');
	});

	it('does not count a pause', async () => {
		const time = await openGame();
		await fireEvent.click(screen.getByRole('button', { name: /start/i }));
		await wait(3);
		await fireEvent.click(screen.getByRole('button', { name: /pause/i }));
		await wait(30);
		await fireEvent.click(screen.getByRole('button', { name: /continue/i }));
		expect(time()).toBe('0:03');
		await wait(1);
		expect(time()).toBe('0:04');
	});

	it.each([
		['with its times', { timeStarted: NOW - 500_000, pauseStartTime: NOW - 340_000 }],
		// An old version lost the start time when the page loaded a paused game.
		['without a start time', {}]
	])('continues a paused game %s after a reload', async (_name, times) => {
		const time = await openGame({
			gamePaused: true,
			pausedTime: 90_000,
			elapsedTime: 70,
			...times
		});
		await wait(20);
		await fireEvent.click(screen.getByRole('button', { name: /continue/i }));
		expect(time()).toBe('1:10');
		await wait(5);
		expect(time()).toBe('1:15');
	});

	it('keeps the time of a paused game after two reloads', async () => {
		let saved = { ...SAVED, gamePaused: true, pausedTime: 90_000, elapsedTime: 70 };
		vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
			if (init) saved = JSON.parse(String(init.body));
			return Response.json({ state: saved });
		});
		for (let i = 0; i < 2; i += 1) {
			const { unmount } = render(GameState, { wordList: WORDS });
			await wait(100);
			unmount();
		}
		expect(saved.elapsedTime).toBe(70);
	});

	it('continues an active game that had a pause before the reload', async () => {
		const time = await openGame({
			gameStarted: true,
			timeStarted: Date.now() - 500_000,
			pausedTime: 90_000,
			elapsedTime: 70
		});
		expect(time()).toBe('1:10');
		await wait(5);
		expect(time()).toBe('1:15');
	});
});
