import type { StateSchema } from '$lib/server/games/store';
import { isInteger, isStringArray, type Fields } from '$lib/server/games/validate';
import { isUuid } from '$lib/server/uuid';
import { WORD_LENGTHS } from '$lib/server/word-games';
import { MAX_GUESSES, type ImpossibleState } from './game.ts';

/** The state of an Impossible Wordle game. The game has no answer before the win. */
export function impossibleSchema(wordLength: number): StateSchema<ImpossibleState> {
	const wordPattern = new RegExp(`^[a-z]{${wordLength}}$`);
	const answerPattern = new RegExp(`^[xc_]{${wordLength}}$`);
	const correct = 'x'.repeat(wordLength);

	function parse({ id, startTime, endTime, guesses, answers }: Fields): ImpossibleState | null {
		if (!isUuid(id) || !isInteger(startTime)) return null;
		if (!isStringArray(guesses, wordPattern) || !isStringArray(answers, answerPattern)) return null;
		if (guesses.length !== answers.length || guesses.length > MAX_GUESSES) return null;
		// Only the last guess can be correct. The end time must agree with it.
		if (answers.slice(0, -1).includes(correct)) return null;
		if (answers.at(-1) === correct) {
			if (!isInteger(endTime, startTime)) return null;
		} else if (endTime !== null) {
			return null;
		}
		return { id, startTime, endTime, guesses, answers };
	}

	/**
	 * The old format is the string `start-guesses-patterns` or
	 * `start-guesses-patterns-end`. Spaces separate the words. An old version
	 * recorded the result when it showed the win, so a won game has a result.
	 */
	function parseOld(value: unknown): ImpossibleState | null {
		if (typeof value !== 'string') return null;
		const [startTime, guesses, answers, endTime, ...rest] = value.split('-');
		if (guesses === undefined || answers === undefined || rest.length > 0) return null;
		return parse({
			id: crypto.randomUUID(),
			// An empty text is not a time, but Number('') is 0.
			startTime: startTime ? Number(startTime) : null,
			endTime: endTime ? Number(endTime) : null,
			guesses: guesses ? guesses.split(' ') : [],
			answers: answers ? answers.split(' ') : []
		});
	}

	return {
		game: 'wordle-impossible',
		version: 1,
		keys: WORD_LENGTHS.map(String),
		maxBytes: 16 * 1024,
		parse,
		parseOld
	};
}
