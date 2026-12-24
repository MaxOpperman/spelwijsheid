import { ImpossibleGame, type ImpossibleState } from './game.ts';
import { impossibleSchema } from './state.ts';
import { getImpossibleStats } from './stats.server.ts';
import type { PageServerLoad, Actions } from './$types';
import { getWordleWords } from '$lib/words.server.ts';
import { createWordGameServer } from '$lib/server/word-game-server';
import { WORD_LENGTHS, type WordLength } from '$lib/server/word-games';

const wordLists = Object.fromEntries(
	WORD_LENGTHS.map((exactLength) => [
		exactLength,
		getWordleWords({
			exactLength,
			splitIjDigraph: true,
			lowercase: true,
			excludeRomanNumeral: true
		})
	])
) as Record<WordLength, string[]>;

// The result of a won game is already stored. An unfinished game has no result.
const server = createWordGameServer({
	lengthCookie: 'wordle-impossible-length',
	getVariant(_visitor, wordLength) {
		const wordList = wordLists[wordLength];
		return {
			key: String(wordLength),
			schema: impossibleSchema(wordLength),
			/** Without a state that the player can finish, this is a new game. */
			createGame(saved?: ImpossibleState) {
				const game = new ImpossibleGame(saved, wordList, wordLength);
				return game.isPlayable() ? game : new ImpossibleGame(undefined, wordList, wordLength);
			}
		};
	},
	getResult: (game: ImpossibleGame) => ({
		id: game.id,
		won: true,
		durationMs: game.getElapsedTime(),
		guessCount: game.guesses.length
	})
});

export const load = (async (event) => {
	const { wordLength, key, game } = await server.load(event);

	return {
		wordLength,
		guesses: game.guesses,
		answers: game.answers,
		answer: game.isWon() ? game.guesses.at(-1)! : null,
		startTime: game.startTime,
		endTime: game.endTime,
		stats: await getImpossibleStats(event.locals.uid, key)
	};
}) satisfies PageServerLoad;

export const actions = {
	enter: server.enter,
	restart: server.restart,
	changeLength: server.changeLength
} satisfies Actions;
