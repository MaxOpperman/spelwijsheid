import type { StateSchema } from '$lib/server/games/store';
import { isInteger, type Fields } from '$lib/server/games/validate';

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
/** The AI service makes this text, so it needs a limit. */
const MAX_PUZZLE_TEXT_LENGTH = 500;

/** A text that is not empty, with a maximum length. */
const isText = (value: unknown, maxLength: number): value is string =>
	typeof value === 'string' && /\S/.test(value) && value.length <= maxLength;

const isTextArray = (value: unknown, maxLength: number): value is string[] =>
	Array.isArray(value) && value.every((item) => isText(item, maxLength));

function parse(value: Fields): PinpointState | null {
	const { word, clues, revealed, solved, failed, previousGuesses, createdAt } = value;
	if (!isText(word, MAX_PUZZLE_TEXT_LENGTH)) return null;
	if (!isTextArray(clues, MAX_PUZZLE_TEXT_LENGTH) || clues.length !== CLUE_COUNT) return null;
	if (!isInteger(revealed, 1, CLUE_COUNT) || !isInteger(createdAt)) return null;
	if (typeof solved !== 'boolean' || typeof failed !== 'boolean' || (solved && failed)) return null;
	if (!isTextArray(previousGuesses, MAX_GUESS_LENGTH)) return null;
	if (previousGuesses.length > CLUE_COUNT) return null;
	return { word, clues, revealed, solved, failed, previousGuesses, createdAt };
}

export const pinpointSchema: StateSchema<PinpointState> = {
	game: 'pinpoint',
	version: 1,
	keys: [''],
	maxBytes: 16 * 1024,
	parse,
	// Before version 1, the games were only in the memory of the server.
	parseOld: () => null
};
