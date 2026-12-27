export interface WordleClues {
	/** The letter at each position, or null if it is unknown. */
	exactPositions: (string | null)[];
	/** For each position, the letters that are in the word but not at that position. */
	wrongPositions: string[][];
	/** The letters that are not in the word. */
	absentLetters: string;
	/** Treat 'ij' as one character. */
	allowIjDigraph: boolean;
}

/** Find the words that agree with all the clues. The words must have the length of the puzzle. */
export function findPossibleWords(words: string[], clues: WordleClues): string[] {
	const { exactPositions, wrongPositions, absentLetters, allowIjDigraph } = clues;
	const absent = new Set(absentLetters.toLowerCase().match(/[a-z]/g) || []);
	const mustInclude = new Set(wrongPositions.flat().map(convertToDigraph));

	function convertToDigraph(letter: string): string {
		return allowIjDigraph && letter === 'ij' ? 'ĳ' : letter;
	}

	function matchesPosition(word: string, index: number, expected: string): boolean {
		// Split mode: check for 'ij' as consecutive characters
		return word.startsWith(convertToDigraph(expected), index);
	}

	const possibleWords = words.filter((word) => {
		// Check exact positions
		if (exactPositions.some((letter, i) => letter && !matchesPosition(word, i, letter))) {
			return false;
		}

		// Check that all required letters are present
		if ([...mustInclude].some((letter) => !word.includes(letter))) return false;

		// Check wrong positions (letter must NOT be at this position)
		if (
			wrongPositions.some((letters, i) =>
				letters.some((letter) => matchesPosition(word, i, letter))
			)
		) {
			return false;
		}

		// Check absent letters
		return ![...absent].some(
			(letter) =>
				!mustInclude.has(letter) && !exactPositions.includes(letter) && word.includes(letter)
		);
	});

	// Different dictionary words can have the same normalized form
	return Array.from(new Set(possibleWords));
}
