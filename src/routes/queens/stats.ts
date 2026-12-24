/** The totals of the won games of one board size. All times are in seconds. */
export interface SizeTimes {
	size: number;
	count: number;
	totalTime: number;
	fastestTime: number;
}

export interface QueensStats {
	gamesWon: number;
	fastestTime: number;
	averageTime: number;
	sizeTimes: Record<number, SizeTimes>;
}

/** Add a won game to the totals. The server does the same with its results. */
export function addResult(sizes: SizeTimes[], size: number, time: number): SizeTimes[] {
	const previous = sizes.find((entry) => entry.size === size);
	const entry = {
		size,
		count: (previous?.count ?? 0) + 1,
		totalTime: (previous?.totalTime ?? 0) + time,
		fastestTime: Math.min(previous?.fastestTime ?? Infinity, time)
	};
	return [...sizes.filter((other) => other !== previous), entry];
}

export function getStats(sizes: SizeTimes[]): QueensStats {
	const gamesWon = sizes.reduce((sum, { count }) => sum + count, 0);
	const totalTime = sizes.reduce((sum, entry) => sum + entry.totalTime, 0);
	return {
		gamesWon,
		fastestTime: gamesWon > 0 ? Math.min(...sizes.map(({ fastestTime }) => fastestTime)) : 0,
		averageTime: gamesWon > 0 ? totalTime / gamesWon : 0,
		sizeTimes: Object.fromEntries(sizes.map((entry) => [entry.size, entry]))
	};
}

export function formatTime(seconds: number): string {
	const mins = Math.floor(seconds / 60);
	const secs = (seconds % 60).toFixed(1);
	if (mins > 0) {
		return `${mins}m ${secs}s`;
	}
	return secs + 's';
}
