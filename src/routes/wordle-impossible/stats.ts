export interface ImpossibleWordleStats {
	totalCorrectGuesses: number;
	bestTime: number | null; // in milliseconds, null if never won
	totalTime: number; // in milliseconds
	gamesPlayed: number;
	guessDistribution: Record<number, number>; // Maps guess count to number of wins
}

/**
 * Calculate average time
 */
export function getAverageTime(stats: ImpossibleWordleStats): number | null {
	if (stats.totalCorrectGuesses === 0) {
		return null;
	}
	return stats.totalTime / stats.totalCorrectGuesses;
}

/**
 * Format time in seconds
 */
export function formatTime(ms: number | null): string {
	if (ms === null) {
		return '--';
	}
	return (ms / 1000).toFixed(1) + 's';
}
