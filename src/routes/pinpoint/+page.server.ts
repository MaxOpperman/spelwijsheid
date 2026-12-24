import { fail, type RequestEvent } from '@sveltejs/kit';
import { readForm } from '$lib/server/request-body';
import { ensureUser } from '$lib/server/visitor';
import type { Actions, PageServerLoad } from './$types';
import { getGenerationState, isQueueFull } from './generation.ts';
import { applyGuess, endGame, getLoadState, parseGuess, startNewGame } from './logic.ts';

export const prerender = false;

export const load = (async ({ locals, depends }) => {
	depends('app:pinpoint');
	return getLoadState(locals.uid);
}) satisfies PageServerLoad;

async function startGame(event: Pick<RequestEvent, 'cookies' | 'locals'>) {
	if (getGenerationState(event.locals.uid) === 'generating') return;
	// Check the queue first, because a visitor without a game needs no user.
	if (isQueueFull() || !startNewGame(event.cookies, await ensureUser(event))) {
		return fail(503, { queueFull: true });
	}
}

export const actions = {
	startGame,

	guess: async ({ request, locals }) => {
		const guess = parseGuess((await readForm(request)).get('guess'));
		if (!guess) return fail(400, { badGuess: true });
		await applyGuess(locals.uid, guess);
	},

	pausePlaying: async ({ locals }) => {
		await endGame(locals.uid);
	},

	newGame: startGame
} satisfies Actions;
