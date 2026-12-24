export interface ImpossibleWordleStats {
	totalCorrectGuesses: number;
	bestTime: number | null; // in milliseconds, null if never won
	totalTime: number; // in milliseconds
	gamesPlayed: number;
	guessDistribution: Record<number, number>; // Maps guess count to number of wins
}

/**
 * Create default stats object
 */
export function createDefaultStats(): ImpossibleWordleStats {
	return {
		totalCorrectGuesses: 0,
		bestTime: null,
		totalTime: 0,
		gamesPlayed: 0,
		guessDistribution: {}
	};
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
 * Read stats from a saved state. The state can be an object, or a JSON string
 * from an old row. An invalid state gives the default stats.
 */
export function parseStats(saved: unknown): ImpossibleWordleStats {
	try {
		const parsed = typeof saved === 'string' ? JSON.parse(saved) : saved;
		// Validate structure
		if (
			parsed &&
			typeof parsed.totalCorrectGuesses === 'number' &&
			(parsed.bestTime === null || typeof parsed.bestTime === 'number') &&
			typeof parsed.totalTime === 'number' &&
			typeof parsed.gamesPlayed === 'number'
		) {
			// Ensure guessDistribution exists (for backwards compatibility)
			if (!parsed.guessDistribution || typeof parsed.guessDistribution !== 'object') {
				parsed.guessDistribution = {};
			}
			return parsed;
		}
	} catch {
		// Invalid JSON, return defaults
	}

	return createDefaultStats();
}

/**
 * Update stats after a game ends
 * @param stats Current stats
 * @param won Whether the player won
 * @param timeMs Time taken in milliseconds
 * @param guessCount Number of guesses used to win (optional, only for wins)
 */
export function updateStats(
	stats: ImpossibleWordleStats,
	won: boolean,
	timeMs: number,
	guessCount?: number
): ImpossibleWordleStats {
	const newStats = { ...stats, guessDistribution: { ...stats.guessDistribution } };

	newStats.gamesPlayed += 1;

	if (won) {
		newStats.totalCorrectGuesses += 1;
		newStats.totalTime += timeMs;

		if (newStats.bestTime === null || timeMs < newStats.bestTime) {
			newStats.bestTime = timeMs;
		}

		// Track guess distribution
		if (guessCount !== undefined && guessCount > 0) {
			newStats.guessDistribution[guessCount] = (newStats.guessDistribution[guessCount] || 0) + 1;
		}
	}

	return newStats;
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
