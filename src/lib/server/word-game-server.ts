import { fail, type RequestEvent } from '@sveltejs/kit';
import { recordResult, type GameResult } from './games/results';
import {
	clearState,
	playerTransaction,
	readState,
	writeState,
	type StateSchema,
	type Transaction
} from './games/store';
import { readForm } from './request-body';
import { ensureUser } from './visitor';
import { getWordLength, parseWordLength, type WordLength } from './word-games';

type Visitor = Pick<RequestEvent, 'cookies' | 'locals'>;

/** The part of a letter game that the common server steps use. */
export interface WordGame<S> {
	/** Submit a guess. The result is false if the game does not permit the word. */
	enter(guess: string): boolean;
	isOver(): boolean;
	toState(): S;
}

/** One variant of a game, for example one locale and one word length. */
export interface WordGameVariant<S extends object, G> {
	key: string;
	schema: StateSchema<S>;
	/** Continue a saved game, or start a new one without a state. */
	createGame(saved?: S): G;
}

/** The parts that are different for each letter game. */
export interface WordGameRules<S extends object, G extends WordGame<S>> {
	lengthCookie: string;
	getVariant(visitor: Visitor, wordLength: WordLength): WordGameVariant<S, G>;
	getResult(game: G): Omit<GameResult, 'game' | 'key'>;
	/** Whether a restart records the active game. Without this rule, a restart has no result. */
	hasResultAtRestart?(game: G): boolean;
}

/** The common server steps of the letter games. Each game supplies its own rules and state. */
export function createWordGameServer<S extends object, G extends WordGame<S>>(
	rules: WordGameRules<S, G>
) {
	/** Get the variant of the game that the player selected. */
	function open(event: Visitor) {
		const { locals } = event;
		const wordLength = getWordLength(event.cookies, rules.lengthCookie);
		const { key, schema, createGame } = rules.getVariant(event, wordLength);
		const { game } = schema;
		return {
			wordLength,
			key,
			/** Read the active game. Without a valid state, this is a new game. */
			async read(tx: Transaction): Promise<G> {
				const saved = await readState(tx, locals.uid, schema, key);
				return createGame(saved.status === 'valid' ? saved.state : undefined);
			},
			/** Save the game. The first save of a new visitor also adds the user. */
			write: async (tx: Transaction, active: G) =>
				writeState(tx, await ensureUser(event, tx), schema, active.toState(), key),
			clear: (tx: Transaction) => clearState(tx, locals.uid, game, key),
			/** Record the result. A game that has a result does not get a second one. */
			record: (tx: Transaction, active: G) =>
				recordResult(tx, locals.uid, { ...rules.getResult(active), game, key })
		};
	}

	/** Change the active game and save it. `change` returns the reason if it rejects the request. */
	async function play(event: Visitor, change: (game: G) => object | undefined) {
		const { read, write, record } = open(event);
		return playerTransaction(event.locals.uid, async (tx) => {
			const game = await read(tx);
			if (game.isOver()) return fail(400, { gameOver: true });
			const rejection = change(game);
			if (rejection) return fail(400, rejection);
			await write(tx, game);
			if (game.isOver()) await record(tx, game);
		});
	}

	return {
		/** Read the selected variant and its active game. */
		async load(event: Visitor) {
			const { wordLength, key, read } = open(event);
			return { wordLength, key, game: await playerTransaction(event.locals.uid, read) };
		},

		play,

		async enter(event: RequestEvent) {
			const guess = (await readForm(event.request)).getAll('guess').join('');
			return play(event, (game) => (game.enter(guess) ? undefined : { badGuess: true }));
		},

		async restart(event: Visitor) {
			const { read, clear, record } = open(event);
			await playerTransaction(event.locals.uid, async (tx) => {
				if (rules.hasResultAtRestart) {
					const game = await read(tx);
					if (rules.hasResultAtRestart(game)) await record(tx, game);
				}
				await clear(tx);
			});
		},

		async changeLength({ request, cookies }: Pick<RequestEvent, 'request' | 'cookies'>) {
			const newLength = parseWordLength((await readForm(request)).get('length'));
			if (!newLength) return fail(400, { badLength: true });
			cookies.set(rules.lengthCookie, String(newLength), { path: '/' });
		}
	};
}
