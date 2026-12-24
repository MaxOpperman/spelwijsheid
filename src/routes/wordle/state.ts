import type { StateSchema } from '$lib/server/games/store';
import { isStringArray, type Fields } from '$lib/server/games/validate';
import { isUuid } from '$lib/server/uuid';
import { WORD_GAME_KEYS } from '$lib/server/word-games';
import { compareWords, MAX_GUESSES, type WordleState } from './game.ts';

/**
 * The state of a Wordle game. Version 1 contains the answer itself. The answer
 * thus does not change with the word list.
 */
export function wordleSchema(wordLength: number, wordList: string[]): StateSchema<WordleState> {
	const wordPattern = new RegExp(`^[a-zĳ]{${wordLength}}$`);
	const typedPattern = new RegExp(`^[a-zĳ]{0,${wordLength}}$`);

	function parse({ id, answer, guesses, typed }: Fields): WordleState | null {
		if (!isUuid(id)) return null;
		if (typeof answer !== 'string' || !wordPattern.test(answer)) return null;
		if (!isStringArray(guesses, wordPattern) || guesses.length > MAX_GUESSES) return null;
		if (typeof typed !== 'string' || !typedPattern.test(typed)) return null;
		// A game ends after the correct guess, so no guess can follow it.
		if (guesses.slice(0, -1).includes(answer)) return null;
		return { id, answer, guesses, typed };
	}

	/**
	 * The old format is the string `index-guesses-patterns`. The index is the
	 * position of the answer in the word list. Spaces separate the words.
	 */
	function parseOld(value: unknown): WordleState | null {
		if (typeof value !== 'string') return null;
		const parts = value.split('-');
		if (parts.length !== 3 || !/^\d+$/.test(parts[0])) return null;

		const answer = wordList[Number(parts[0])];
		if (answer === undefined) return null;
		const rows = parts[1].split(' ');
		const patterns = parts[2] ? parts[2].split(' ') : [];

		// If a pattern does not agree with the answer, the word list changed after
		// the guess. The player then cannot find the answer with these patterns.
		const guesses = rows.slice(0, patterns.length);
		if (patterns.some((pattern, i) => compareWords(guesses[i] ?? '', answer) !== pattern)) {
			return null;
		}

		// An old version permitted guesses after the end of the game. Remove them.
		const played = guesses.slice(0, MAX_GUESSES);
		const win = played.indexOf(answer);
		const typed = rows[patterns.length] ?? '';
		return parse({
			id: crypto.randomUUID(),
			answer,
			guesses: win === -1 ? played : played.slice(0, win + 1),
			// An old version also accepted other text as letters.
			typed: typedPattern.test(typed) ? typed : ''
		});
	}

	return { game: 'wordle', version: 1, keys: WORD_GAME_KEYS, maxBytes: 1024, parse, parseOld };
}
