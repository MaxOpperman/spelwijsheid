import { fail, type Cookies } from '@sveltejs/kit';
import { Game, MAX_GUESSES } from './game.ts';
import { wordleSchema } from './state.ts';
import { getWordleStats } from './stats.server.ts';
import type { PageServerLoad, Actions } from './$types';
import { getWordleWords } from '$lib/words.server.ts';
import { LOCALES } from '$lib/stores/locale';
import { recordResult } from '$lib/server/games/results';
import {
	clearState,
	playerTransaction,
	readState,
	writeState,
	type Transaction
} from '$lib/server/games/store';
import { getLocale, getWordGameKey, getWordLength, type WordLength } from '$lib/server/word-games';

const WORD_LENGTHS: WordLength[] = [4, 5, 6, 7];

/** Pre-compute word lists for every supported locale and word length. */
const wordListsByLocale: Record<string, Record<WordLength, string[]>> = Object.fromEntries(
	LOCALES.map(({ value: locale }) => [
		locale,
		Object.fromEntries(
			WORD_LENGTHS.map((len) => [len, getWordleWords({ exactLength: len, locale })])
		) as Record<WordLength, string[]>
	])
);

function getWordList(locale: string, wordLength: WordLength): string[] {
	const lists = wordListsByLocale[locale] ?? wordListsByLocale['en-US'];
	return lists[wordLength];
}

/** Get the variant of the game that the player selected, and its saved state. */
function getVariant(cookies: Cookies, locals: App.Locals) {
	const locale = locals.user?.locale ?? getLocale(cookies);
	const wordLength = getWordLength(cookies, 'wordle-length');
	const wordList = getWordList(locale, wordLength);
	const key = getWordGameKey(locale, wordLength);
	const schema = wordleSchema(wordLength, wordList);

	return {
		wordLength,
		key,
		/** Read the active game. Without a valid state, this is a new game. */
		async readGame(tx: Transaction): Promise<Game> {
			const saved = await readState(tx, locals.uid, schema, key);
			const state = saved.status === 'valid' ? saved.state : undefined;
			return new Game(state, wordList, wordLength);
		},
		writeGame: (tx: Transaction, game: Game) =>
			writeState(tx, locals.uid, schema, game.toState(), key)
	};
}

/** Record the result of a game. A game that has a result does not get a second one. */
async function recordGame(tx: Transaction, uid: string, key: string, game: Game): Promise<void> {
	await recordResult(tx, uid, {
		id: game.id,
		game: 'wordle',
		key,
		won: game.isWon(),
		guessCount: game.answers.length
	});
}

export const load = (async ({ cookies, locals }) => {
	const { wordLength, key, readGame } = getVariant(cookies, locals);
	const game = await playerTransaction(locals.uid, readGame);

	return {
		wordLength,
		guesses: game.guesses,
		answers: game.answers,
		answer: game.answers.length >= MAX_GUESSES ? game.answer : null,
		answerUsesDigraph: game.answer.includes('ĳ'),
		stats: await getWordleStats(locals.uid, key)
	};
}) satisfies PageServerLoad;

export const actions = {
	update: async ({ request, cookies, locals }) => {
		const { readGame, writeGame } = getVariant(cookies, locals);
		const keyPress = (await request.formData()).get('key');

		return playerTransaction(locals.uid, async (tx) => {
			const game = await readGame(tx);
			if (game.isOver()) return fail(400, { gameOver: true });
			if (typeof keyPress !== 'string' || !game.press(keyPress)) {
				return fail(400, { badGuess: true });
			}
			await writeGame(tx, game);
		});
	},

	enter: async ({ request, cookies, locals }) => {
		const { key, readGame, writeGame } = getVariant(cookies, locals);
		const guess = (await request.formData()).getAll('guess').join('');

		return playerTransaction(locals.uid, async (tx) => {
			const game = await readGame(tx);
			if (game.isOver()) return fail(400, { gameOver: true });
			if (!game.enter(guess)) return fail(400, { badGuess: true });
			await writeGame(tx, game);
			if (game.isOver()) await recordGame(tx, locals.uid, key, game);
		});
	},

	restart: async ({ cookies, locals }) => {
		const { key, readGame } = getVariant(cookies, locals);

		await playerTransaction(locals.uid, async (tx) => {
			const game = await readGame(tx);
			// An unfinished game is a loss only after one or more guesses. A finished
			// game has a result, but an old version recorded it here, at the restart.
			if (game.answers.length > 0) await recordGame(tx, locals.uid, key, game);
			await clearState(tx, locals.uid, 'wordle', key);
		});
	},

	changeLength: async ({ request, cookies }) => {
		const data = await request.formData();
		const newLength = data.get('length');
		cookies.set('wordle-length', String(newLength), { path: '/' });
	}
} satisfies Actions;
