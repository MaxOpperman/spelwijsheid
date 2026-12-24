import { fail, type RequestEvent } from '@sveltejs/kit';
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
import { readForm } from '$lib/server/request-body';
import { ensureUser } from '$lib/server/visitor';
import {
	getLocale,
	getWordGameKey,
	getWordLength,
	parseWordLength,
	type WordLength
} from '$lib/server/word-games';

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
function getVariant(event: Pick<RequestEvent, 'cookies' | 'locals'>) {
	const { cookies, locals } = event;
	const locale = getLocale(cookies, locals.user?.locale);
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
		/** Save the game. The first save of a new visitor also adds the user. */
		writeGame: async (tx: Transaction, game: Game) =>
			writeState(tx, await ensureUser(event, tx), schema, game.toState(), key)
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

export const load = (async (event) => {
	const { locals } = event;
	const { wordLength, key, readGame } = getVariant(event);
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
	update: async (event) => {
		const { locals } = event;
		const { readGame, writeGame } = getVariant(event);
		const keyPress = (await readForm(event.request)).get('key');

		return playerTransaction(locals.uid, async (tx) => {
			const game = await readGame(tx);
			if (game.isOver()) return fail(400, { gameOver: true });
			if (typeof keyPress !== 'string' || !game.press(keyPress)) {
				return fail(400, { badGuess: true });
			}
			await writeGame(tx, game);
		});
	},

	enter: async (event) => {
		const { locals } = event;
		const { key, readGame, writeGame } = getVariant(event);
		const guess = (await readForm(event.request)).getAll('guess').join('');

		return playerTransaction(locals.uid, async (tx) => {
			const game = await readGame(tx);
			if (game.isOver()) return fail(400, { gameOver: true });
			if (!game.enter(guess)) return fail(400, { badGuess: true });
			await writeGame(tx, game);
			if (game.isOver()) await recordGame(tx, locals.uid, key, game);
		});
	},

	restart: async (event) => {
		const { locals } = event;
		const { key, readGame } = getVariant(event);

		await playerTransaction(locals.uid, async (tx) => {
			const game = await readGame(tx);
			// An unfinished game is a loss only after one or more guesses. A finished
			// game has a result, but an old version recorded it here, at the restart.
			if (game.answers.length > 0) await recordGame(tx, locals.uid, key, game);
			await clearState(tx, locals.uid, 'wordle', key);
		});
	},

	changeLength: async ({ request, cookies }) => {
		const newLength = parseWordLength((await readForm(request)).get('length'));
		if (!newLength) return fail(400, { badLength: true });
		cookies.set('wordle-length', String(newLength), { path: '/' });
	}
} satisfies Actions;
