import type { Actions, PageServerLoad } from './$types';
import { applyGuess, endGame, getLoadState, startNewGame } from './logic.ts';

export const prerender = false;

export const load = (async ({ locals, depends }) => {
	depends('app:pinpoint');
	return getLoadState(locals.uid);
}) satisfies PageServerLoad;

export const actions = {
	startGame: async ({ cookies, locals }) => {
		startNewGame(cookies, locals.uid);
	},

	guess: async ({ request, locals }) => {
		const formData = await request.formData();
		await applyGuess(locals.uid, formData.get('guess'));
	},

	pausePlaying: async ({ locals }) => {
		await endGame(locals.uid);
	},

	newGame: async ({ cookies, locals }) => {
		startNewGame(cookies, locals.uid);
	}
} satisfies Actions;
