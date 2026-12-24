import { Game, MAX_GUESSES, type WordleState } from './game.ts';
import { wordleSchema } from './state.ts';
import { getWordleStats } from './stats.server.ts';
import type { PageServerLoad, Actions } from './$types';
import { getWordleWords } from '$lib/words.server.ts';
import { LOCALES, type Locale } from '$lib/stores/locale';
import { readForm } from '$lib/server/request-body';
import { createWordGameServer } from '$lib/server/word-game-server';
import { getLocale, getWordGameKey, WORD_LENGTHS, type WordLength } from '$lib/server/word-games';

/** Pre-compute word lists for every supported locale and word length. */
const wordListsByLocale = Object.fromEntries(
	LOCALES.map(({ value: locale }) => [
		locale,
		Object.fromEntries(
			WORD_LENGTHS.map((len) => [len, getWordleWords({ exactLength: len, locale })])
		)
	])
) as Record<Locale, Record<WordLength, string[]>>;

const server = createWordGameServer({
	lengthCookie: 'wordle-length',
	getVariant({ cookies, locals }, wordLength) {
		const locale = getLocale(cookies, locals.user?.locale);
		const wordList = wordListsByLocale[locale][wordLength];
		return {
			key: getWordGameKey(locale, wordLength),
			schema: wordleSchema(wordLength, wordList),
			createGame: (saved?: WordleState) => new Game(saved, wordList, wordLength)
		};
	},
	getResult: (game: Game) => ({
		id: game.id,
		won: game.isWon(),
		guessCount: game.answers.length
	}),
	// An unfinished game is a loss only after one or more guesses. A finished
	// game has a result, but an old version recorded it here, at the restart.
	hasResultAtRestart: (game) => game.answers.length > 0
});

export const load = (async (event) => {
	const { wordLength, key, game } = await server.load(event);

	return {
		wordLength,
		guesses: game.guesses,
		answers: game.answers,
		answer: game.answers.length >= MAX_GUESSES ? game.answer : null,
		answerUsesDigraph: game.answer.includes('ĳ'),
		stats: await getWordleStats(event.locals.uid, key)
	};
}) satisfies PageServerLoad;

export const actions = {
	/** Get one key from a browser without JavaScript. */
	update: async (event) => {
		const key = (await readForm(event.request)).get('key');
		return server.play(event, (game) =>
			typeof key === 'string' && game.press(key) ? undefined : { badGuess: true }
		);
	},
	enter: server.enter,
	restart: server.restart,
	changeLength: server.changeLength
} satisfies Actions;
