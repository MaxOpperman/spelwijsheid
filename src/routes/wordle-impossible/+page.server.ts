import { fail, type Cookies } from '@sveltejs/kit';
import { ImpossibleGame } from './game.ts';
import { impossibleSchema } from './state.ts';
import { getImpossibleStats } from './stats.server.ts';
import type { PageServerLoad, Actions } from './$types';
import { getWordleWords } from '$lib/words.server.ts';
import { recordResult } from '$lib/server/games/results';
import {
	clearState,
	playerTransaction,
	readState,
	writeState,
	type Transaction
} from '$lib/server/games/store';
import { getWordLength } from '$lib/server/word-games';

const wordLists = {
	4: getWordleWords({
		exactLength: 4,
		splitIjDigraph: true,
		lowercase: true,
		excludeRomanNumeral: true
	}),
	5: getWordleWords({
		exactLength: 5,
		splitIjDigraph: true,
		lowercase: true,
		excludeRomanNumeral: true
	}),
	6: getWordleWords({
		exactLength: 6,
		splitIjDigraph: true,
		lowercase: true,
		excludeRomanNumeral: true
	}),
	7: getWordleWords({
		exactLength: 7,
		splitIjDigraph: true,
		lowercase: true,
		excludeRomanNumeral: true
	})
};

/** Get the variant of the game that the player selected, and its saved state. */
function getVariant(cookies: Cookies, locals: App.Locals) {
	const wordLength = getWordLength(cookies, 'wordle-impossible-length');
	const wordList = wordLists[wordLength];
	const key = String(wordLength);
	const schema = impossibleSchema(wordLength);

	return {
		wordLength,
		key,
		/** Read the active game. Without a state that the player can finish, this is a new game. */
		async readGame(tx: Transaction): Promise<ImpossibleGame> {
			const saved = await readState(tx, locals.uid, schema, key);
			if (saved.status === 'valid') {
				const game = new ImpossibleGame(saved.state, wordList, wordLength);
				if (game.isPlayable()) return game;
			}
			return new ImpossibleGame(undefined, wordList, wordLength);
		},
		writeGame: (tx: Transaction, game: ImpossibleGame) =>
			writeState(tx, locals.uid, schema, game.toState(), key)
	};
}

export const load = (async ({ cookies, locals }) => {
	const { wordLength, key, readGame } = getVariant(cookies, locals);
	const game = await playerTransaction(locals.uid, readGame);

	return {
		wordLength,
		guesses: game.guesses,
		answers: game.answers,
		answer: game.isWon() ? game.guesses.at(-1)! : null,
		startTime: game.startTime,
		endTime: game.endTime,
		stats: await getImpossibleStats(locals.uid, key)
	};
}) satisfies PageServerLoad;

export const actions = {
	enter: async ({ request, cookies, locals }) => {
		const { key, readGame, writeGame } = getVariant(cookies, locals);
		const guess = (await request.formData()).getAll('guess').join('');

		return playerTransaction(locals.uid, async (tx) => {
			const game = await readGame(tx);
			// This game has no guess limit. Only a win ends it.
			if (game.isWon()) return fail(400, { gameOver: true });
			if (!game.enter(guess)) return fail(400, { badGuess: true });
			await writeGame(tx, game);
			if (game.isWon()) {
				await recordResult(tx, locals.uid, {
					id: game.id,
					game: 'wordle-impossible',
					key,
					won: true,
					durationMs: game.getElapsedTime(),
					guessCount: game.guesses.length
				});
			}
		});
	},

	restart: async ({ cookies, locals }) => {
		const { key } = getVariant(cookies, locals);

		// The result of a won game is already stored. An unfinished game has no result.
		await playerTransaction(locals.uid, (tx) =>
			clearState(tx, locals.uid, 'wordle-impossible', key)
		);
	},

	changeLength: async ({ request, cookies }) => {
		const data = await request.formData();
		const newLength = data.get('length');
		cookies.set('wordle-impossible-length', String(newLength), { path: '/' });
	}
} satisfies Actions;
