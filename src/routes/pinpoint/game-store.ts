import type { StateSchema } from '$lib/server/games/store';
import { isInteger, isStringArray, type Fields } from '$lib/server/games/validate';

export interface PinpointState {
	/** The answer. The browser gets it only after the end of the game. */
	word: string;
	clues: string[];
	revealed: number;
	solved: boolean;
	failed: boolean;
	previousGuesses: string[];
	createdAt: number;
}

export const CLUE_COUNT = 5;
export const MAX_GUESS_LENGTH = 100;

const TEXT_PATTERN = /\S/;

function parse(value: Fields): PinpointState | null {
	const { word, clues, revealed, solved, failed, previousGuesses, createdAt } = value;
	if (typeof word !== 'string' || !TEXT_PATTERN.test(word)) return null;
	if (!isStringArray(clues, TEXT_PATTERN) || clues.length !== CLUE_COUNT) return null;
	if (!isInteger(revealed, 1, CLUE_COUNT) || !isInteger(createdAt)) return null;
	if (typeof solved !== 'boolean' || typeof failed !== 'boolean' || (solved && failed)) return null;
	if (!isStringArray(previousGuesses, TEXT_PATTERN)) return null;
	return { word, clues, revealed, solved, failed, previousGuesses, createdAt };
}

export const pinpointSchema: StateSchema<PinpointState> = {
	game: 'pinpoint',
	version: 1,
	parse,
	// Before version 1, the games were only in the memory of the server.
	parseOld: () => null
};

// The progress of the generation stays in memory. A restart stops the
// generation, and the player can then start it again.
const generationState = new Map<string, 'generating' | 'failed'>();

export function getGenerationState(id: string): 'generating' | 'failed' | null {
	return generationState.get(id) ?? null;
}

export function setGenerationState(id: string, state: 'generating' | 'failed'): void {
	generationState.set(id, state);
}

export function clearGenerationState(id: string): void {
	generationState.delete(id);
}
