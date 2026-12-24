import { getPermittedWords } from '$lib/words.server.ts';

export interface ImpossibleState {
	id: string;
	startTime: number;
	/** The time of the win, or null for an active game */
	endTime: number | null;
	guesses: string[];
	/** The pattern of each guess. The word list cannot give them, because the game selects them. */
	answers: string[];
}

/** The rules have no guess limit. This number only limits the size of the saved game. */
export const MAX_GUESSES = 500;

export class ImpossibleGame {
	id: string;
	guesses: string[];
	answers: string[];
	wordList: string[];
	possibleWords: string[];
	wordLength: number;
	startTime: number;
	endTime: number | null;

	/**
	 * Continue a saved game, or start a new game without a saved state
	 */
	constructor(saved: ImpossibleState | undefined, wordList: string[], wordLength: number = 5) {
		this.wordList = wordList;
		this.wordLength = wordLength;
		this.id = saved?.id ?? crypto.randomUUID();
		this.startTime = saved?.startTime ?? Date.now();
		this.endTime = saved?.endTime ?? null;
		this.guesses = saved?.guesses ?? [];
		this.answers = saved?.answers ?? [];

		// Rebuild possible words from guesses/answers
		this.possibleWords = this.filterPossibleWords(wordList, this.guesses, this.answers);
	}

	/**
	 * Filter word list based on previous guesses and answers
	 */
	private filterPossibleWords(words: string[], guesses: string[], answers: string[]): string[] {
		let possible = [...words];

		for (let i = 0; i < guesses.length; i++) {
			const guess = guesses[i];
			const answer = answers[i];

			possible = possible.filter((word) => {
				// Check if this word would produce the same answer for this guess
				const testAnswer = this.computeAnswer(guess, word);
				return testAnswer === answer;
			});
		}

		return possible;
	}

	/**
	 * Compute answer pattern for a guess against a target word
	 */
	private computeAnswer(guess: string, targetWord: string): string {
		const available = Array.from(targetWord);
		const answer = Array(this.wordLength).fill('_');

		// First, find exact matches
		for (let i = 0; i < this.wordLength; i += 1) {
			if (guess[i] === available[i]) {
				answer[i] = 'x';
				available[i] = ' ';
			}
		}

		// Then find close matches
		for (let i = 0; i < this.wordLength; i += 1) {
			if (answer[i] === '_') {
				const index = available.indexOf(guess[i]);
				if (index !== -1) {
					answer[i] = 'c';
					available[index] = ' ';
				}
			}
		}

		return answer.join('');
	}

	/**
	 * Choose the answer pattern that maximizes remaining possibilities.
	 *
	 * This is the core of the "impossible" game mechanics:
	 * 1. For each word in the current possibility set, compute what pattern would be shown
	 *    if that word were the answer (e.g., "xxc__" means exact, exact, close, wrong, wrong)
	 * 2. Group all possible words by their pattern - words that produce the same pattern are grouped together
	 * 3. Select the pattern group with the MOST words - this keeps the maximum number of possibilities alive
	 * 4. Update the possibility set to only include words from the chosen pattern group
	 * 5. Return the chosen pattern to display to the player
	 *
	 * Example: If player guesses "house" and we have 100 possible words:
	 * - 30 words would produce pattern "x____" (h correct, rest wrong)
	 * - 50 words would produce pattern "_x___" (o correct, rest wrong)
	 * - 20 words would produce pattern "xxxxx" (perfect match)
	 * We choose pattern "_x___" because it keeps 50 possibilities alive (the most),
	 * making it harder for the player to narrow down the answer.
	 *
	 * @param guess The player's guess
	 * @returns The answer pattern that maximizes remaining word possibilities
	 */
	private chooseAdversarialAnswer(guess: string): string {
		// Group possible words by the answer pattern they would produce
		// Key: pattern string (e.g., "xxc__"), Value: array of words that produce this pattern
		const patternGroups = new Map<string, string[]>();

		for (const word of this.possibleWords) {
			const pattern = this.computeAnswer(guess, word);
			if (!patternGroups.has(pattern)) {
				patternGroups.set(pattern, []);
			}
			patternGroups.get(pattern)!.push(word);
		}

		// Find the pattern with the most words (maximizes remaining possibilities = maximizes difficulty)
		// Collect all patterns that tie for the maximum count to ensure uniform random selection
		let maxCount = 0;
		const tiedPatterns: Array<{ pattern: string; words: string[] }> = [];

		for (const [pattern, words] of patternGroups) {
			if (words.length > maxCount) {
				// Found a new maximum - clear previous ties and start fresh
				maxCount = words.length;
				tiedPatterns.length = 0;
				tiedPatterns.push({ pattern, words });
			} else if (words.length === maxCount) {
				// This pattern ties with the current maximum - add it to the collection
				tiedPatterns.push({ pattern, words });
			}
		}

		// Randomly select from tied patterns with uniform distribution
		// This ensures fair randomization when multiple patterns have the same count
		const selected = tiedPatterns[Math.floor(Math.random() * tiedPatterns.length)];

		// Update possible words to only those matching the chosen pattern
		// This ensures future guesses are evaluated against a consistent set
		this.possibleWords = selected.words;

		return selected.pattern;
	}

	/**
	 * Check if the player can continue or has won. After a change of the word list,
	 * it is possible that no word agrees with the saved patterns. Then nobody can
	 * finish the game.
	 */
	isPlayable(): boolean {
		return this.isWon() || this.possibleWords.length > 0;
	}

	/**
	 * Check if the game is won
	 */
	isWon(): boolean {
		return this.answers.at(-1) === 'x'.repeat(this.wordLength);
	}

	/**
	 * Check if the game ended. The rules have no guess limit, so only a win ends it.
	 */
	isOver(): boolean {
		return this.isWon();
	}

	/**
	 * Get elapsed time in milliseconds
	 */
	getElapsedTime(): number {
		if (this.endTime) {
			return this.endTime - this.startTime;
		}
		return Date.now() - this.startTime;
	}

	/**
	 * Update game state based on a guess. Returns true if valid.
	 */
	enter(word: string): boolean {
		const valid = getPermittedWords(this.wordList).has(word);

		if (!valid || this.guesses.length >= MAX_GUESSES) return false;

		// Choose the adversarial answer pattern
		const answer = this.chooseAdversarialAnswer(word);

		this.guesses.push(word);
		this.answers.push(answer);

		// If game is won, record end time
		if (answer === 'x'.repeat(this.wordLength)) {
			this.endTime = Date.now();
		}

		return true;
	}

	/**
	 * Get the state to save
	 */
	toState(): ImpossibleState {
		const { id, startTime, endTime, guesses, answers } = this;
		return { id, startTime, endTime, guesses, answers };
	}
}
