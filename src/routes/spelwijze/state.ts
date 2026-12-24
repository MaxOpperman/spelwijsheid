import { LOCALES } from '$lib/stores/locale';
import type { StateSchema } from '$lib/server/games/store';
import {
	isInteger,
	isNumber,
	isRecord,
	isStringArray,
	type Fields
} from '$lib/server/games/validate';

/** The state that the browser saves. All times are in milliseconds, but `elapsedTime` is in seconds. */
export interface SpelwijzeState {
	gameId: string;
	/** The first letter is mandatory. Empty strings fill the array. */
	chars: string[];
	foundWords: string[];
	gameStarted: boolean;
	gameComplete: boolean;
	gamePaused: boolean;
	score: number;
	timeStarted: number | null;
	pausedTime: number;
	pauseStartTime: number | null;
	elapsedTime: number;
}

const MAX_CHARS = 10;
/** The app selects letters for a maximum of 65 words, or a fixed set with less than 500. */
const MAX_FOUND_WORDS = 1000;
const MAX_ID_LENGTH = 64;
const WORD_PATTERN = /^\S{1,64}$/u;
/** An empty string, one letter, or the two letters of the Dutch ij. */
const CHAR_PATTERN = /^(\p{L}|ij)?$/u;

const isTimeOrNull = (value: unknown): value is number | null => value === null || isNumber(value);

function parse(value: Fields): SpelwijzeState | null {
	const { gameId, chars, foundWords, gameStarted, gameComplete, gamePaused } = value;
	const { score, timeStarted, pausedTime, pauseStartTime, elapsedTime } = value;

	if (typeof gameId !== 'string' || !gameId || gameId.length > MAX_ID_LENGTH) return null;
	if (!isStringArray(chars, CHAR_PATTERN) || chars.length > MAX_CHARS) return null;
	if (!chars[0] || !isStringArray(foundWords, WORD_PATTERN)) return null;
	if (foundWords.length > MAX_FOUND_WORDS) return null;
	if (typeof gameStarted !== 'boolean' || typeof gameComplete !== 'boolean') return null;
	if (typeof gamePaused !== 'boolean' || !isInteger(score)) return null;
	if (!isTimeOrNull(timeStarted) || !isTimeOrNull(pauseStartTime)) return null;
	if (!isNumber(pausedTime) || !isInteger(elapsedTime)) return null;

	return {
		gameId,
		chars,
		foundWords,
		gameStarted,
		gameComplete,
		gamePaused,
		score,
		timeStarted,
		pausedTime,
		pauseStartTime,
		elapsedTime
	};
}

/** Check if the player started the game. */
export function hasProgress(state: SpelwijzeState): boolean {
	return state.gameStarted || state.gamePaused || state.gameComplete || state.foundWords.length > 0;
}

/**
 * The old format has the same fields, but the server did not check it. The game
 * used a default value for each field that was not there. An old version could
 * also save a negative time just after the start of a game.
 */
function parseOld(value: unknown): SpelwijzeState | null {
	if (!isRecord(value)) return null;
	const { elapsedTime } = value;
	return parse({
		gameId: value.gameId,
		chars: value.chars,
		foundWords: value.foundWords ?? [],
		gameStarted: value.gameStarted ?? false,
		gameComplete: value.gameComplete ?? false,
		gamePaused: value.gamePaused ?? false,
		score: value.score ?? 0,
		timeStarted: value.timeStarted ?? null,
		pausedTime: value.pausedTime ?? 0,
		pauseStartTime: value.pauseStartTime ?? null,
		elapsedTime: typeof elapsedTime === 'number' ? Math.max(0, elapsedTime) : 0
	});
}

export const spelwijzeSchema: StateSchema<SpelwijzeState> = {
	game: 'spelwijze',
	version: 1,
	keys: LOCALES.map(({ value }) => value),
	maxBytes: 32 * 1024,
	parse,
	parseOld
};
