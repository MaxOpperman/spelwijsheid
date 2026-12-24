import { getGuessDistribution, getTotals, getWinStreaks } from '$lib/server/games/results';
import type { WordleStats } from './stats.ts';

/** Calculate the statistics of one locale and word length from the results. */
export async function getWordleStats(userId: string, key: string): Promise<WordleStats> {
	const [[totals], streaks, distribution] = await Promise.all([
		getTotals(userId, 'wordle', key),
		getWinStreaks(userId, 'wordle', key),
		getGuessDistribution(userId, 'wordle', key)
	]);
	return {
		currentStreak: streaks.current,
		maxStreak: streaks.max,
		gamesPlayed: totals?.played ?? 0,
		gamesWon: totals?.won ?? 0,
		guessDistribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, ...distribution }
	};
}
