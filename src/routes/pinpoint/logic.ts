import type { Cookies } from '@sveltejs/kit';
import {
	clearState,
	playerTransaction,
	readState,
	writeState,
	type Transaction
} from '$lib/server/games/store';
import { PINPOINT_LIFETIME_MS } from '$lib/server/session';
import { isCorrectGuess } from '$lib/utils';
import { generatePuzzle, getLocaleFromCookies } from './puzzle.ts';
import { getGenerationState, startGeneration, stopGeneration } from './generation.ts';
import { CLUE_COUNT, MAX_GUESS_LENGTH, pinpointSchema, type PinpointState } from './game-store.ts';

/** Read the game of a visitor. An expired or invalid game is the same as no game. */
async function readGame(tx: Transaction, uid: string): Promise<PinpointState | null> {
	const saved = await readState(tx, uid, pinpointSchema);
	if (saved.status !== 'valid') return null;
	return saved.state.createdAt < Date.now() - PINPOINT_LIFETIME_MS ? null : saved.state;
}

export async function getLoadState(uid: string) {
	const game = await playerTransaction(uid, (tx) => readGame(tx, uid));
	const generation = getGenerationState(uid);
	if (!game) {
		return {
			started: false as const,
			generating: generation === 'generating',
			generationFailed: generation === 'failed'
		};
	}

	return {
		started: true as const,
		generating: generation === 'generating',
		generationFailed: generation === 'failed',
		clues: game.clues,
		revealed: game.revealed,
		solved: game.solved,
		failed: game.failed,
		previousGuesses: game.previousGuesses,
		word: game.solved || game.failed ? game.word : null
	};
}

/** Start the generation of a puzzle. The result is false if the queue is full. */
export function startNewGame(cookies: Cookies, uid: string): boolean {
	const locale = getLocaleFromCookies(cookies);
	return startGeneration(uid, async (isCurrent) => {
		const { word, clues } = await generatePuzzle(locale);
		await playerTransaction(uid, async (tx) => {
			// The visitor can stop the game or delete the data during the generation.
			if (!isCurrent()) return;
			await writeState(tx, uid, pinpointSchema, {
				word,
				clues,
				revealed: 1,
				solved: false,
				failed: false,
				previousGuesses: [],
				createdAt: Date.now()
			});
		});
	});
}

/** Check a guess. A long text would make the calculation of the edit distance slow. */
export function parseGuess(value: FormDataEntryValue | null): string | null {
	const guess = typeof value === 'string' ? value.trim().toLowerCase() : '';
	return guess && guess.length <= MAX_GUESS_LENGTH ? guess : null;
}

export async function applyGuess(uid: string, guess: string): Promise<void> {
	await playerTransaction(uid, async (tx) => {
		const game = await readGame(tx, uid);
		if (!game || game.solved || game.failed) return;

		let change: Partial<PinpointState>;
		if (isCorrectGuess(guess, game.word)) {
			change = { solved: true };
		} else {
			const previousGuesses = [...game.previousGuesses, guess];
			change =
				game.revealed < CLUE_COUNT
					? { previousGuesses, revealed: game.revealed + 1 }
					: { previousGuesses, failed: true };
		}
		await writeState(tx, uid, pinpointSchema, { ...game, ...change });
	});
}

export async function endGame(uid: string): Promise<void> {
	stopGeneration(uid);
	await playerTransaction(uid, (tx) => clearState(tx, uid, pinpointSchema.game));
}

/**
 * Delete all data in memory of a visitor. The saved game is a row of the user, so
 * the deletion of the user also deletes the game.
 */
export function forgetPlayer(uid: string): void {
	stopGeneration(uid);
}
