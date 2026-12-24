import { getGuessDistribution, getTotals } from '$lib/server/games/results';
import type { ImpossibleWordleStats } from './stats.ts';

/** Calculate the statistics of one word length from the results. */
export async function getImpossibleStats(
	userId: string,
	key: string
): Promise<ImpossibleWordleStats> {
	const [[totals], guessDistribution] = await Promise.all([
		getTotals(userId, 'wordle-impossible', key),
		getGuessDistribution(userId, 'wordle-impossible', key)
	]);
	return {
		totalCorrectGuesses: totals?.won ?? 0,
		bestTime: totals?.bestTimeMs ?? null,
		totalTime: totals?.totalTimeMs ?? 0,
		gamesPlayed: totals?.played ?? 0,
		guessDistribution
	};
}
