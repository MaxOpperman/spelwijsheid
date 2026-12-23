import { fail } from '@sveltejs/kit';
import { ImpossibleGame } from './game.ts';
import type { PageServerLoad, Actions } from './$types';
import { getWordleWords } from '$lib/words.server.ts';
import { parseStats, updateStats } from './stats.ts';
import { getGameState, setGameState, clearGameState, recordGameResult } from '$lib/server/user';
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

export const load = (async ({ cookies, locals }) => {
	const wordLength = getWordLength(cookies, 'wordle-impossible-length');
	const lengthKey = String(wordLength);
	const wordList = wordLists[wordLength];
	const savedGame = await getGameState<string>(locals.uid, 'wordle-impossible', lengthKey);
	const game = new ImpossibleGame(savedGame ?? undefined, wordList, wordLength);
	let stats = parseStats(await getGameState(locals.uid, 'wordle-impossible-stats', lengthKey));

	// If the game just ended, check if we need to update stats
	if (game.endTime && game.guesses.length > 0) {
		const lastRecordedGame = await getGameState<string>(
			locals.uid,
			'wordle-impossible-lastrec',
			lengthKey
		);
		// Create a more robust game ID that includes:
		// - startTime: when the game began
		// - endTime: when the game finished
		// - guessCount: number of guesses made (prevents duplicate entries if times match)
		// - first/last guess: adds uniqueness based on actual game content
		const currentGameId = `${game.startTime}-${game.endTime}-${game.guesses.length}-${game.guesses[0]}-${game.guesses[game.guesses.length - 1]}`;

		// Only update stats if this game hasn't been recorded yet
		if (lastRecordedGame !== currentGameId) {
			const won = game.isWon();
			const timeMs = game.getElapsedTime();
			const guessCount = won ? game.guesses.length : undefined;
			stats = updateStats(stats, won, timeMs, guessCount);
			await setGameState(locals.uid, 'wordle-impossible-stats', stats, lengthKey);
			await setGameState(locals.uid, 'wordle-impossible-lastrec', currentGameId, lengthKey);
			// Record a timed result row for unified average-time analytics.
			await recordGameResult({
				userId: locals.uid,
				game: 'wordle-impossible',
				locale: lengthKey,
				won,
				durationMs: won ? timeMs : null
			});
		}
	}

	return {
		wordLength,
		guesses: game.guesses,
		answers: game.answers,
		answer: game.isWon() ? game.getCurrentAnswer() : null,
		startTime: game.startTime,
		endTime: game.endTime,
		stats
	};
}) satisfies PageServerLoad;

export const actions = {
	enter: async ({ request, cookies, locals }) => {
		const wordLength = getWordLength(cookies, 'wordle-impossible-length');
		const lengthKey = String(wordLength);
		const wordList = wordLists[wordLength];
		const savedGame = await getGameState<string>(locals.uid, 'wordle-impossible', lengthKey);
		const game = new ImpossibleGame(savedGame ?? undefined, wordList, wordLength);

		// This game has no guess limit. Only a win ends it.
		if (game.isWon()) {
			return fail(400, { gameOver: true });
		}

		const data = await request.formData();
		const guess = data.getAll('guess') as string[];

		if (!game.enter(guess)) {
			return fail(400, { badGuess: true });
		}

		await setGameState(locals.uid, 'wordle-impossible', game.toString(), lengthKey);
	},

	restart: async ({ cookies, locals }) => {
		const wordLength = getWordLength(cookies, 'wordle-impossible-length');
		const lengthKey = String(wordLength);

		// Clear the saved board to start a new game
		await clearGameState(locals.uid, 'wordle-impossible', lengthKey);
		// Also clear the last recorded game ID so a new game can be tracked
		await clearGameState(locals.uid, 'wordle-impossible-lastrec', lengthKey);
	},

	changeLength: async ({ request, cookies }) => {
		const data = await request.formData();
		const newLength = data.get('length');
		cookies.set('wordle-impossible-length', String(newLength), { path: '/' });
	}
} satisfies Actions;
