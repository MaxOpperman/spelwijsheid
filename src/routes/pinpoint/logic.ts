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
import {
	clearGenerationState,
	CLUE_COUNT,
	getGenerationState,
	MAX_GUESS_LENGTH,
	pinpointSchema,
	setGenerationState,
	type PinpointState
} from './game-store.ts';

/** The generation that can store its puzzle, for each visitor. */
const generationTokens = new Map<string, symbol>();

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

export function startNewGame(cookies: Cookies, uid: string): void {
	if (getGenerationState(uid) === 'generating') return;

	const token = Symbol();
	generationTokens.set(uid, token);
	setGenerationState(uid, 'generating');
	const isCurrent = () => generationTokens.get(uid) === token;

	const locale = getLocaleFromCookies(cookies);
	void generatePuzzle(locale)
		.then(({ word, clues }) =>
			playerTransaction(uid, async (tx) => {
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
			})
		)
		.then(() => {
			if (isCurrent()) stopGeneration(uid);
		})
		.catch(() => {
			if (isCurrent()) setGenerationState(uid, 'failed');
		});
}

export async function applyGuess(
	uid: string,
	guessInput: FormDataEntryValue | null
): Promise<void> {
	const guess = typeof guessInput === 'string' ? guessInput.trim().toLowerCase() : '';
	if (!guess || guess.length > MAX_GUESS_LENGTH) return;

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

/** Clear the generation data. A puzzle in generation is then not stored. */
function stopGeneration(uid: string): void {
	generationTokens.delete(uid);
	clearGenerationState(uid);
}

/**
 * Delete all data in memory of a visitor. The saved game is a row of the user, so
 * the deletion of the user also deletes the game.
 */
export function forgetPlayer(uid: string): void {
	stopGeneration(uid);
}
