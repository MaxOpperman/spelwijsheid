import type { RequestEvent } from '@sveltejs/kit';
import { playerTransaction, readState, writeState } from '$lib/server/games/store';
import { ensureUser } from '$lib/server/visitor';
import type { Locale } from '$lib/stores/locale';
import { hasProgress, spelwijzeSchema, type SpelwijzeState } from './state';

/** Get the saved game of a locale. The result is null without a valid game. */
export async function getSavedGame(uid: string, locale: Locale): Promise<SpelwijzeState | null> {
	const saved = await playerTransaction(uid, (tx) => readState(tx, uid, spelwijzeSchema, locale));
	return saved.status === 'valid' ? saved.state : null;
}

/** Save a game. The result is false if the saved game is already complete. */
export async function saveGame(
	visitor: Pick<RequestEvent, 'cookies' | 'locals'>,
	locale: Locale,
	state: SpelwijzeState
): Promise<boolean> {
	// The page makes a new game when it opens. Do not add a user for this game before
	// the visitor starts it.
	if (!visitor.locals.user && !hasProgress(state)) return true;

	const uid = await ensureUser(visitor);
	return playerTransaction(uid, async (tx) => {
		const saved = await readState(tx, uid, spelwijzeSchema, locale);
		// A late request or an old tab must not open a completed game again.
		if (
			saved.status === 'valid' &&
			saved.state.gameComplete &&
			saved.state.gameId === state.gameId &&
			!state.gameComplete
		) {
			return false;
		}
		await writeState(tx, uid, spelwijzeSchema, state, locale);
		return true;
	});
}
