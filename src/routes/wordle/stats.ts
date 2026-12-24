export interface WordleStats {
	currentStreak: number;
	maxStreak: number;
	gamesPlayed: number;
	gamesWon: number;
	guessDistribution: {
		1: number;
		2: number;
		3: number;
		4: number;
		5: number;
		6: number;
	};
}
