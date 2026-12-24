<script lang="ts">
	import { browser } from '$app/environment';
	import { onMount, untrack } from 'svelte';
	import { base } from '$app/paths';
	import generateFilteredWords, { generateRandomChars, normalizeIjDigraph } from '$lib/solver';
	import WelcomeScreen from './WelcomeScreen.svelte';
	import GameView from './GameView.svelte';
	import LoadingState from '$lib/components/LoadingState.svelte';
	import { t } from '$lib/i18n';

	interface Props {
		wordList: string[];
		locale?: string;
	}

	let { wordList, locale = 'en-US' }: Props = $props();

	// The game keeps its first locale. A late save must not go to the game of a new locale.
	const SAVE_URL = untrack(
		() => `${base}/api/games/spelwijze?locale=${encodeURIComponent(locale)}`
	);

	const MAX_CHARS = 10; // 1 mandatory + up to 9 optional (6-10 total range)

	// Game state
	let chars: string[] = $state.raw(Array(MAX_CHARS).fill(''));
	let gameStarted = $state(false);
	let gamePaused = $state(false);
	let foundWords: string[] = $state.raw([]);
	let gameComplete = $state(false);
	let score = $state(0);
	let timeStarted: number | null = $state(null);
	let pausedTime = $state(0); // Total time paused
	let pauseStartTime: number | null = null;
	let currentTime = $state(Date.now());
	let timer: ReturnType<typeof setInterval> | undefined;
	let gameId = '';
	let wordInput = $state('');
	let hasSavedGame = $state(false);
	let isReady = $state(false); // Track if component is ready

	const inputChars = $derived(chars.filter(Boolean));
	const totalPossibleWords = $derived(
		inputChars.length >= 1 ? generateFilteredWords(wordList, inputChars, false).length : 0
	);

	// Calculate elapsed time (excluding paused time)
	const elapsedTime = $derived(
		timeStarted ? Math.floor((currentTime - timeStarted - pausedTime) / 1000) : 0
	);
	const formattedTime = $derived(
		`${Math.floor(elapsedTime / 60)}:${(elapsedTime % 60).toString().padStart(2, '0')}`
	);

	// Calculate completion percentage
	const completionPercentage = $derived(
		totalPossibleWords > 0 ? Math.round((foundWords.length / totalPossibleWords) * 100) : 0
	);

	// Load game state from the server on mount
	onMount(async () => {
		if (browser) {
			await loadGameFromServer();
			// Only generate new game if no saved game was found
			if (!gameId) {
				generateNewGame();
			}
		}
		isReady = true; // Component is now ready
	});

	function generateNewGame() {
		const newChars = generateRandomChars(wordList);
		chars = [...newChars, ...Array(MAX_CHARS - newChars.length).fill('')];
		gameId = Date.now().toString();
		foundWords = [];
		gameComplete = false;
		gameStarted = false;
		gamePaused = false;
		score = 0;
		timeStarted = null;
		pausedTime = 0;
		pauseStartTime = null;
		wordInput = '';
		stopTimer();
		hasSavedGame = true;
		saveGameToServer();
	}

	let saveTimer: ReturnType<typeof setTimeout> | undefined;

	function saveGameToServer() {
		if (!browser || !gameId) return;

		// Debounce: send changes that follow each other in one write.
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(flushGameToServer, 1000);
	}

	function flushGameToServer() {
		saveTimer = undefined;
		if (!browser || !gameId) return;

		const gameState = {
			gameId,
			chars,
			foundWords,
			gameStarted,
			gameComplete,
			gamePaused,
			score,
			timeStarted,
			pausedTime,
			pauseStartTime,
			elapsedTime
		};

		fetch(SAVE_URL, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(gameState)
		})
			.then(({ status, headers }) => {
				// Above the write limit: save the last state again, if no newer save waits.
				if (status !== 429 || saveTimer) return;
				const delay = Number(headers.get('retry-after')) || 1;
				saveTimer = setTimeout(flushGameToServer, delay * 1000);
			})
			.catch(() => {
				/* best-effort */
			});
	}

	async function loadGameFromServer() {
		if (!browser) return;

		try {
			const res = await fetch(SAVE_URL);
			if (!res.ok) return;
			const { state: gameState } = await res.json();
			if (!gameState) return;

			gameId = gameState.gameId || '';
			chars = gameState.chars || Array(MAX_CHARS).fill('');
			foundWords = gameState.foundWords || [];
			gameStarted = gameState.gameStarted || false;
			gameComplete = gameState.gameComplete || false;
			gamePaused = gameState.gamePaused || false;
			score = gameState.score || 0;
			pausedTime = gameState.pausedTime || 0;
			pauseStartTime = gameState.pauseStartTime || null;
			hasSavedGame = gameId !== '';

			// Restore time state
			if (gameState.timeStarted && gameStarted && !gameComplete) {
				if (gamePaused) {
					// If game was paused when saved, restore the time state without starting timer
					timeStarted = gameState.timeStarted;
					currentTime = Date.now();
				} else {
					// If game was active when saved, adjust time for elapsed time
					timeStarted = Date.now() - gameState.elapsedTime * 1000 - pausedTime;
				}
			}
			if (gameStarted && !gameComplete && !gamePaused) startTimer();
			checkCompletion();
			saveGameToServer();
		} catch (e) {
			console.error('Error loading game from server:', e);
		}
	}

	// Start the timer when the game begins or continues. Also update the current
	// time: an old value is before the start time, and then the timer is negative.
	function startTimer() {
		currentTime = Date.now();
		timeStarted ??= currentTime;
		timer ??= setInterval(() => {
			currentTime = Date.now();
		}, 1000);
	}

	function stopTimer() {
		clearInterval(timer);
		timer = undefined;
	}

	function startGame() {
		if (inputChars.length >= 1) {
			gameStarted = true;
			gamePaused = false; // Ensure we're not paused when starting
			startTimer();
			saveGameToServer();
		}
	}

	function pauseGame() {
		if (!gameStarted || gameComplete || gamePaused) return;
		gamePaused = true;
		gameStarted = false; // Return to welcome screen when paused
		pauseStartTime = Date.now();
		stopTimer();
		saveGameToServer();
	}

	function resumeGame() {
		if (gameComplete || !gamePaused) return;
		gamePaused = false;
		gameStarted = true; // Resume the game
		if (pauseStartTime) {
			pausedTime += Date.now() - pauseStartTime;
			pauseStartTime = null;
		}
		startTimer();
		saveGameToServer();
	}

	function submitWord() {
		const word = normalizeIjDigraph(wordInput.toLowerCase().trim(), inputChars);
		if (!word) return;

		// Check if word uses only available characters
		const allPossible = generateFilteredWords(wordList, inputChars, false);

		if (allPossible.includes(word)) {
			if (!foundWords.includes(word)) {
				foundWords = [...foundWords, word].sort((a, b) => a.length - b.length);
				checkCompletion();
				saveGameToServer();
			}
		}

		wordInput = '';
	}

	function handleWordInputKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			submitWord();
		}
	}

	/** End the game when the player found all the words. */
	function checkCompletion() {
		if (gameComplete || foundWords.length === 0 || foundWords.length !== totalPossibleWords) return;
		gameComplete = true;
		stopTimer();
		calculateFinalScore();
	}

	function calculateFinalScore() {
		// Score based on: words found + time bonus + completion bonus
		const wordsBonus = foundWords.length * 10;
		const timeBonus = Math.max(0, 300 - elapsedTime); // Bonus for completing under 5 minutes
		const completionBonus = gameComplete ? 100 : 0;
		score = wordsBonus + timeBonus + completionBonus;
	}
</script>

{#if !isReady}
	<LoadingState label={$t('common.loading')} detail={$t('gameState.preparingGame')} />
{:else if !gameStarted}
	<WelcomeScreen
		{inputChars}
		{totalPossibleWords}
		{hasSavedGame}
		{gamePaused}
		onStartGame={startGame}
		onResumeGame={resumeGame}
		onNewGame={generateNewGame}
	/>
{:else}
	<GameView
		{chars}
		{foundWords}
		{gameComplete}
		{gamePaused}
		{formattedTime}
		{totalPossibleWords}
		{completionPercentage}
		bind:wordInput
		{score}
		onPauseGame={pauseGame}
		onResumeGame={resumeGame}
		onResetGame={generateNewGame}
		onSubmitWord={submitWord}
		onKeydown={handleWordInputKeydown}
	/>
{/if}
