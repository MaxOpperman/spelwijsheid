import { fail, type RequestEvent } from '@sveltejs/kit';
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
import { readForm } from '$lib/server/request-body';
import { ensureUser } from '$lib/server/visitor';
import { getWordLength, parseWordLength } from '$lib/server/word-games';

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
function getVariant(event: Pick<RequestEvent, 'cookies' | 'locals'>) {
	const { cookies, locals } = event;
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
		/** Save the game. The first save of a new visitor also adds the user. */
		writeGame: async (tx: Transaction, game: ImpossibleGame) =>
			writeState(tx, await ensureUser(event, tx), schema, game.toState(), key)
	};
}

export const load = (async (event) => {
	const { locals } = event;
	const { wordLength, key, readGame } = getVariant(event);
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
	enter: async (event) => {
		const { locals } = event;
		const { key, readGame, writeGame } = getVariant(event);
		const guess = (await readForm(event.request)).getAll('guess').join('');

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

	restart: async (event) => {
		const { locals } = event;
		const { key } = getVariant(event);

		// The result of a won game is already stored. An unfinished game has no result.
		await playerTransaction(locals.uid, (tx) =>
			clearState(tx, locals.uid, 'wordle-impossible', key)
		);
	},

	changeLength: async ({ request, cookies }) => {
		const newLength = parseWordLength((await readForm(request)).get('length'));
		if (!newLength) return fail(400, { badLength: true });
		cookies.set('wordle-impossible-length', String(newLength), { path: '/' });
	}
} satisfies Actions;
