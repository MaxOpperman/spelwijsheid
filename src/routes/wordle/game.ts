import { getPermittedWords } from '$lib/words.server.ts';

/** The number of guesses that a player has in one game */
export const MAX_GUESSES = 6;

export interface WordleState {
	id: string;
	answer: string;
	/** The guesses that the player submitted. The answer gives their patterns. */
	guesses: string[];
	/** The letters of the next guess. Only a browser without JavaScript sends them. */
	typed: string;
}

/**
 * Compare a guess with the answer. The pattern has one character for each
 * letter: `x` is correct, `c` is in a different position, and `_` is absent.
 */
export function compareWords(guess: string, answer: string): string {
	const letters = Array.from(guess);
	const available = Array.from(answer);
	const pattern = Array(letters.length).fill('_');

	// first, find exact matches
	for (let i = 0; i < letters.length; i += 1) {
		if (letters[i] === available[i]) {
			pattern[i] = 'x';
			available[i] = ' ';
		}
	}

	// then find close matches (this has to happen
	// in a second step, otherwise an early close
	// match can prevent a later exact match)
	for (let i = 0; i < letters.length; i += 1) {
		if (pattern[i] === '_') {
			const index = available.indexOf(letters[i]);
			if (index !== -1) {
				pattern[i] = 'c';
				available[index] = ' ';
			}
		}
	}

	return pattern.join('');
}

export class Game {
	private state: WordleState;
	private allowed: Set<string>;
	private wordLength: number;

	/**
	 * Continue a saved game, or start a new game without a saved state
	 */
	constructor(saved: WordleState | undefined, wordList: string[], wordLength: number = 5) {
		this.allowed = getPermittedWords(wordList);
		this.wordLength = wordLength;
		this.state = saved ?? {
			id: crypto.randomUUID(),
			answer: wordList[Math.floor(Math.random() * wordList.length)],
			guesses: [],
			typed: ''
		};
	}

	get id(): string {
		return this.state.id;
	}

	get answer(): string {
		return this.state.answer;
	}

	/**
	 * One item for each row of the board. The row after the last submitted
	 * guess contains the typed letters.
	 */
	get guesses(): string[] {
		const { guesses, typed } = this.state;
		return [...guesses, typed, ...Array(MAX_GUESSES).fill('')].slice(0, MAX_GUESSES);
	}

	/**
	 * The pattern of each submitted guess
	 */
	get answers(): string[] {
		return this.state.guesses.map((guess) => compareWords(guess, this.answer));
	}

	/**
	 * Check if the last guess is the answer
	 */
	isWon(): boolean {
		return this.state.guesses.at(-1) === this.answer;
	}

	/**
	 * Check if the game ended. A game ends after a win or after the last guess.
	 */
	isOver(): boolean {
		return this.isWon() || this.state.guesses.length >= MAX_GUESSES;
	}

	/**
	 * Change the typed letters. Returns false if the key is not `backspace` or
	 * one letter, or if the row is full.
	 */
	press(key: string): boolean {
		const { typed } = this.state;
		if (key === 'backspace') {
			this.state = { ...this.state, typed: typed.slice(0, -1) };
			return true;
		}
		if (!/^[a-zĳ]$/.test(key) || typed.length >= this.wordLength) return false;
		this.state = { ...this.state, typed: typed + key };
		return true;
	}

	/**
	 * Update game state based on a guess of a word. Returns
	 * true if the guess was valid, false otherwise
	 */
	enter(word: string): boolean {
		if (!this.allowed.has(word)) return false;
		this.state = { ...this.state, guesses: [...this.state.guesses, word], typed: '' };
		return true;
	}

	/**
	 * Get the state to save
	 */
	toState(): WordleState {
		return this.state;
	}
}
