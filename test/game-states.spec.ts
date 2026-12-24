import { describe, expect, it, vi } from 'vitest';
import type { StateSchema } from '../src/lib/server/games/store';

vi.mock('$lib/server/db', () => ({ db: {} }));
vi.mock('../src/lib/server/db', () => ({ db: {} }));
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

const { wordleSchema } = await import('../src/routes/wordle/state');
const { impossibleSchema } = await import('../src/routes/wordle-impossible/state');
const { queensSchema } = await import('../src/routes/queens/state');
const { spelwijzeSchema } = await import('../src/routes/spelwijze/state');
const { MAX_SIZE } = await import('../src/routes/queens/game');
const { parseState } = await import('../src/lib/server/games/store');
const { pinpointSchema } = await import('../src/routes/pinpoint/game-store');

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const WORDS = ['apple', 'brick', 'cloud', 'dwarf', 'eight', 'fudge', 'ghost'];
const wordle = wordleSchema(5, WORDS);
const impossible = impossibleSchema(5);

/** Test that the schema accepts a state, and rejects it after each change of one field. */
function describeCurrentFormat<S extends object>(
	schema: StateSchema<S>,
	valid: S[],
	base: S,
	changes: [string, unknown][]
) {
	it('accepts valid states, and removes unknown fields', () => {
		for (const state of [base, ...valid]) {
			expect(schema.parse({ ...state, version: 1, other: 1 })).toEqual(state);
		}
	});

	it.each(changes)('rejects the field %s with the value %j', (field, value) => {
		expect(schema.parse({ ...base, [field]: value })).toBeNull();
	});
}

const UNREADABLE: unknown[] = [null, 42, '', 'text', [], {}, '{"a":1}', '1-2-3-4-5-6'];

describe('Wordle state', () => {
	const base = { id: ID, answer: 'apple', guesses: ['brick'], typed: 'gh' };
	describeCurrentFormat(
		wordle,
		[
			{ ...base, guesses: ['brick', 'apple'], typed: '' },
			{ ...base, answer: 'ĳsbaa', typed: 'ĳ' }
		],
		base,
		[
			['id', 'x'],
			['answer', 'app'],
			['answer', null],
			['guesses', 'brick'],
			['guesses', ['bric']],
			['guesses', [1]],
			['guesses', Array(7).fill('brick')],
			['guesses', ['apple', 'brick']],
			['typed', null],
			['typed', 'abcdef'],
			['typed', '- ']
		]
	);

	it.each([
		['a new game', '0-     -', [], ''],
		['typed letters', '0-brick cl    -_____', ['brick'], 'cl'],
		['a won game', '0-brick apple    -_____ xxxxx', ['brick', 'apple'], ''],
		['text that is not a letter', '0-brick c1    -_____', ['brick'], ''],
		['guesses after a win', '0-apple brick    -xxxxx _____', ['apple'], '']
	])('reads the old format of %s', (_name, old, guesses, typed) => {
		expect(wordle.parseOld(old)).toEqual({
			id: expect.any(String),
			answer: 'apple',
			guesses,
			typed
		});
	});

	it('removes the guesses after the sixth guess', () => {
		const guesses = [...Array(7).fill('brick'), 'apple'];
		const patterns = [...Array(7).fill('_____'), 'xxxxx'];
		const old = `0-${guesses.join(' ')}-${patterns.join(' ')}`;
		expect(wordle.parseOld(old)?.guesses).toEqual(Array(6).fill('brick'));
	});

	it.each([
		...UNREADABLE,
		'7-     -',
		'NaN-     -',
		'0- xxxxx xxxxx',
		// The saved key `-xxxxx xxxxx` changed the results in an old version.
		'0--xxxxx xxxxx    -',
		'0-brick-_____ _____',
		// The pattern does not agree with the answer, because the word list changed.
		'0-brick     -xc___'
	])('rejects the old state %j', (old) => {
		expect(wordle.parseOld(old)).toBeNull();
	});
});

describe('Impossible Wordle state', () => {
	const base = {
		id: ID,
		startTime: 1000,
		endTime: null as number | null,
		guesses: ['brick'],
		answers: ['__x__']
	};
	const won = { ...base, endTime: 2000, guesses: ['brick', 'apple'], answers: ['_____', 'xxxxx'] };
	describeCurrentFormat(impossible, [won, { ...base, guesses: [], answers: [] }], base, [
		['id', null],
		['startTime', -1],
		['startTime', null],
		['endTime', 2000],
		['guesses', ['bric']],
		['guesses', []],
		['answers', ['xxxx?']],
		['answers', ['xxxxx']]
	]);

	it('rejects a guess after the win, and an end before the start', () => {
		expect(impossible.parse({ ...won, answers: ['xxxxx', 'xxxxx'] })).toBeNull();
		expect(impossible.parse({ ...won, endTime: 999 })).toBeNull();
	});

	it.each([
		['a new game', '1000--', { guesses: [], answers: [] }],
		['an active game', '1000-brick-__x__', {}],
		['a won game', '1000-brick apple-_____ xxxxx-2000', won]
	])('reads the old format of %s', (_name, old, expected) => {
		expect(impossible.parseOld(old)).toEqual({ ...base, ...expected, id: expect.any(String) });
	});

	it.each([...UNREADABLE, '-brick-_____', 'x-brick-_____', '1000-brick', '1000-brick-xxxxx'])(
		'rejects the old state %j',
		(old) => {
			expect(impossible.parseOld(old)).toBeNull();
		}
	);
});

describe('Queens state', () => {
	// Each row is one region.
	const rows = [0, 1, 2, 3, 4, 5];
	const regions = rows.map((region) => Array(6).fill(region));
	const solved = ['q00000', '00q000', '0000q0', '0q0000', '000q00', '00000q'];
	const base = {
		id: ID,
		size: 6,
		regions,
		cells: ['x00000', '0q0000', ...Array(4).fill('000000')],
		moves: 3,
		pausedTime: 1.5,
		completionTime: null as number | null
	};
	const oldRegions = regions.map((row) => row.join('')).join(',');
	const oldGame = `6|${base.cells.join(',')}|${oldRegions}|1000|3`;
	const oldSolved = `6|${solved.join(',')}|${oldRegions}|1000|3`;

	describeCurrentFormat(
		queensSchema,
		[
			{ ...base, cells: solved, completionTime: 12.5 },
			{ ...base, cells: solved }
		],
		base,
		[
			['id', 'x'],
			['size', 5],
			['size', 13],
			['size', '6'],
			['regions', null],
			['regions', regions.slice(1)],
			['regions', [...regions.slice(1), Array(6).fill(6)]],
			['regions', [...regions.slice(1), 'text']],
			['regions', [...regions.slice(1), [5]]],
			// One region has no cell.
			['regions', [...regions.slice(1), regions[1]]],
			['cells', solved.slice(1)],
			['cells', Array(6).fill('00000?')],
			['moves', 1.5],
			['pausedTime', -1],
			['pausedTime', 1e12],
			// The board is not solved.
			['completionTime', 5],
			['completionTime', 'x']
		]
	);

	it('rejects a completion time that is out of range', () => {
		expect(queensSchema.parse({ ...base, cells: solved, completionTime: 1e12 })).toBeNull();
	});

	it.each([
		['a text', oldGame, { pausedTime: 0 }],
		[
			'a text with the time values',
			{ game: oldGame, meta: { pausedTime: 1.5, lastCompletionTime: 9 } },
			{}
		],
		[
			'invalid time values',
			{ game: oldGame, meta: { pausedTime: null, lastCompletionTime: null } },
			{ pausedTime: 0 }
		],
		[
			'a completed game',
			{ game: oldSolved, meta: { pausedTime: 0, lastCompletionTime: 9 } },
			{ cells: solved, pausedTime: 0, completionTime: 9 }
		],
		[
			'a completed game without time values',
			oldSolved,
			{ cells: solved, pausedTime: 0, completionTime: 0 }
		]
	])('reads the old format with %s', (_name, old, expected) => {
		expect(queensSchema.parseOld(old)).toEqual({ ...base, ...expected, id: expect.any(String) });
	});

	describe('with size 12', () => {
		const regions = Array.from({ length: 12 }, (_, region) => Array<number>(12).fill(region));
		const read = (rows: string[]) =>
			queensSchema.parseOld(
				`12|${Array(12).fill('0'.repeat(12)).join(',')}|${rows.join(',')}|1000|0`
			);

		it('reads the old format with regions in base 36', () => {
			const rows = regions.map((row) => row.map((region) => region.toString(36)).join(''));
			expect(read(rows)?.regions).toEqual(regions);
		});

		it('rejects the regions of the first versions, because they are ambiguous', () => {
			const rows = regions.map((row) => row.join(''));
			expect(read(rows)).toBeNull();
			// Those versions loaded only the first 12 characters, and saved them again.
			expect(read(rows.map((row) => row.slice(0, 12)))).toBeNull();
		});
	});

	it.each([...UNREADABLE, 'BOARD-DATA', '6|000000|', { game: 1, meta: {} }])(
		'rejects the old state %j',
		(old) => {
			expect(queensSchema.parseOld(old)).toBeNull();
		}
	);
});

describe('Spelwijze state', () => {
	const base = {
		gameId: '1790000000000',
		chars: ['a', 'ĳ', 'ij', 's', 't', 'e', '', '', '', ''],
		foundWords: ['saté'],
		gameStarted: true,
		gameComplete: false,
		gamePaused: false,
		score: 0,
		timeStarted: 1000 as number | null,
		pausedTime: 250,
		pauseStartTime: null as number | null,
		elapsedTime: 12
	};
	describeCurrentFormat(
		spelwijzeSchema,
		[{ ...base, timeStarted: null, pauseStartTime: 2000 }],
		base,
		[
			['gameId', ''],
			['gameId', 1],
			['chars', []],
			['chars', ['', 'a']],
			['chars', ['ab']],
			['chars', Array(11).fill('a')],
			['foundWords', ['']],
			['foundWords', null],
			['gameStarted', 1],
			['gameComplete', null],
			['gamePaused', 'no'],
			['score', null],
			['timeStarted', 'x'],
			['pauseStartTime', undefined],
			['pausedTime', -1],
			['elapsedTime', -1]
		]
	);

	it('reads the old format, also with a negative time', () => {
		expect(spelwijzeSchema.parseOld(base)).toEqual(base);
		expect(spelwijzeSchema.parseOld({ ...base, elapsedTime: -1 })).toEqual({
			...base,
			elapsedTime: 0
		});
	});

	it('uses the default values of the game for fields that are not there', () => {
		const { gameId, chars } = base;
		expect(spelwijzeSchema.parseOld({ gameId, chars })).toEqual({
			gameId,
			chars,
			foundWords: [],
			gameStarted: false,
			gameComplete: false,
			gamePaused: false,
			score: 0,
			timeStarted: null,
			pausedTime: 0,
			pauseStartTime: null,
			elapsedTime: 0
		});
	});

	it.each([...UNREADABLE, { found: ['kaas'], time: 12 }])('rejects the old state %j', (old) => {
		expect(spelwijzeSchema.parseOld(old)).toBeNull();
	});
});

describe('Pinpoint state', () => {
	const base = {
		word: 'fruit',
		clues: ['a', 'b', 'c', 'd', 'e'],
		revealed: 2,
		solved: false,
		failed: false,
		previousGuesses: ['tree'],
		createdAt: 1000
	};
	describeCurrentFormat(pinpointSchema, [{ ...base, solved: true }], base, [
		['word', ' '],
		['word', 1],
		['clues', ['a']],
		['clues', 'abcde'],
		['revealed', 0],
		['revealed', 6],
		['solved', null],
		['failed', null],
		['previousGuesses', ['']],
		['createdAt', null]
	]);

	it('rejects a game that is solved and failed', () => {
		expect(pinpointSchema.parse({ ...base, solved: true, failed: true })).toBeNull();
	});

	it.each([...UNREADABLE, base])('has no old format, so it rejects %j', (old) => {
		expect(pinpointSchema.parseOld(old)).toBeNull();
	});
});

describe('stored states of one user', () => {
	it('have a fixed maximum number and size, which is much smaller than the request limit', () => {
		const schemas = [wordle, impossible, queensSchema, spelwijzeSchema, pinpointSchema];
		// Wordle has three locales with four word lengths.
		expect(schemas.map(({ game, keys }) => [game, new Set(keys).size])).toEqual([
			['wordle', 12],
			['wordle-impossible', 4],
			['queens', 1],
			['spelwijze', 3],
			['pinpoint', 1]
		]);
		for (const { maxBytes } of schemas) expect(maxBytes).toBeLessThanOrEqual(32 * 1024);
	});

	it('accept the largest game that the rules permit', () => {
		const row = '0'.repeat(MAX_SIZE);
		const regions = Array.from({ length: MAX_SIZE }, (_, i) => Array(MAX_SIZE).fill(i));
		const board = { size: MAX_SIZE, regions, cells: Array(MAX_SIZE).fill(row), moves: 1e9 };
		const queens = { ...board, id: ID, pausedTime: 1.5, completionTime: null };
		expect(parseState(queensSchema, queens)).not.toBeNull();
		const guesses = Array(500).fill('zzzzzzz');
		const answers = Array(500).fill('_______');
		const game = { id: ID, startTime: Date.now(), endTime: null, guesses, answers };
		expect(parseState(impossibleSchema(7), game)).not.toBeNull();
		expect(parseState(impossibleSchema(7), { ...game, guesses: [...guesses, 'a'] })).toBeNull();
		const puzzle = { word: 'x'.repeat(500), clues: Array(5).fill('é'.repeat(500)) };
		const pinpoint = { ...puzzle, revealed: 5, solved: false, failed: true, createdAt: 1 };
		const previousGuesses = Array(5).fill('é'.repeat(100));
		expect(parseState(pinpointSchema, { ...pinpoint, previousGuesses })).not.toBeNull();
		for (const change of [
			{ previousGuesses: [...previousGuesses, 'a'] },
			{ previousGuesses: ['x'.repeat(101)] },
			{ word: 'x'.repeat(501), previousGuesses },
			{ clues: Array(5).fill('x'.repeat(501)), previousGuesses }
		]) {
			expect(parseState(pinpointSchema, { ...pinpoint, ...change })).toBeNull();
		}
	});
});
