import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { gameStates, users } from '../src/lib/server/db/schema';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

const { dbProxy, setReal } = createDbProxy();
vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
const { env } = vi.hoisted(() => ({ env: {} as Record<string, string | undefined> }));
vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

const page = await import('../src/routes/pinpoint/+page.server');
const { forgetPlayer } = await import('../src/routes/pinpoint/logic');
const { FAILURE_LIFETIME_MS } = await import('../src/routes/pinpoint/generation');
const { deleteUser } = await import('../src/lib/server/data-lifecycle');
const { PINPOINT_LIFETIME_MS } = await import('../src/lib/server/session');

const PUZZLE = { word: 'mushroom', clues: ['Enoki', 'Oyster', 'Shiitake', 'Button', 'Portobello'] };

let client: PGlite;
let db: Awaited<ReturnType<typeof createMigratedDb>>['db'];
let uid: string;
let locals: App.Locals;
let cookies: Map<string, string>;
/** Send the answer of the AI service. The test controls when the generation ends. */
let answerAi: (response: Response) => void;
/** The answers of all requests to the AI service, in order. */
let answers: ((response: Response) => void)[];

const aiResponse = () =>
	new Response(JSON.stringify({ message: { content: JSON.stringify(PUZZLE) } }));

beforeAll(async () => {
	({ client, db } = await createMigratedDb());
	setReal(db);
});

afterAll(async () => {
	await client.close();
});

beforeEach(async () => {
	await client.exec('TRUNCATE TABLE users CASCADE;');
	const [user] = await db.insert(users).values({}).returning();
	uid = user.id;
	locals = { uid, user };
	cookies = new Map();
	Object.assign(env, { PINPOINT_MAX_CONCURRENT: undefined, PINPOINT_MAX_QUEUE: undefined });
	for (const method of ['info', 'warn', 'error'] as const) {
		vi.spyOn(console, method).mockImplementation(() => {});
	}
	answers = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(
			() =>
				new Promise<Response>((resolve) => {
					answerAi = resolve;
					answers.push(resolve);
				})
		)
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function makeEvent(fields: Record<string, string> = {}) {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.append(name, value);
	return {
		locals,
		cookies: {
			get: (name: string) => cookies.get(name),
			set: (name: string, value: string) => cookies.set(name, value)
		},
		depends: () => {},
		request: new Request('http://localhost/', { method: 'POST', body })
	} as never;
}

const load = async () => (await page.load(makeEvent())) as Record<string, unknown>;
const guess = (word: string) => page.actions.guess(makeEvent({ guess: word }));

async function startGame() {
	await page.actions.startGame(makeEvent());
	answerAi(aiResponse());
	await vi.waitFor(async () => expect(await load()).toMatchObject({ started: true }));
	await vi.waitFor(async () => expect(await load()).toMatchObject({ generating: false }));
}

/** Change the saved state directly. */
const patchState = (patch: object) =>
	client.query('UPDATE game_states SET state = state || $1::jsonb', [JSON.stringify(patch)]);

describe('Pinpoint game', () => {
	it('generates one puzzle at a time, and keeps the answer on the server', async () => {
		expect(await load()).toEqual({ started: false, generating: false, generationFailed: false });
		await page.actions.startGame(makeEvent());
		await page.actions.startGame(makeEvent());
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(await load()).toMatchObject({ started: false, generating: true });

		answerAi(aiResponse());
		await vi.waitFor(async () => expect(await load()).toMatchObject({ generating: false }));
		const data = await load();
		expect(data).toMatchObject({ started: true, revealed: 1, word: null });
		expect(JSON.stringify(data)).not.toContain(PUZZLE.word);
	});

	it('continues after a restart of the process', async () => {
		await startGame();
		await guess('tree');
		const before = await load();

		vi.resetModules();
		const restarted = await import('../src/routes/pinpoint/+page.server');
		expect(restarted.load).not.toBe(page.load);
		expect(await restarted.load(makeEvent())).toEqual(before);
		await restarted.actions.guess(makeEvent({ guess: 'mushrom' }));
		expect(await restarted.load(makeEvent())).toMatchObject({ solved: true, word: PUZZLE.word });
	});

	it('gives the answer after five wrong guesses, and then ignores guesses', async () => {
		await startGame();
		for (const word of ['a', ' ', 'b', 'x'.repeat(101), 'c', 'd']) await guess(word);
		expect(await load()).toMatchObject({ revealed: 5, failed: false, word: null });
		await guess('e');
		const data = await load();
		expect(data).toMatchObject({
			failed: true,
			word: PUZZLE.word,
			previousGuesses: ['a', 'b', 'c', 'd', 'e']
		});
		await guess(PUZZLE.word);
		expect(await load()).toEqual(data);
	});

	it('ignores a guess without a game or without a text', async () => {
		expect(await guess('tree')).toBeUndefined();
		for (const reply of [await guess('x'.repeat(101)), await page.actions.guess(makeEvent())]) {
			expect(reply).toMatchObject({ status: 400 });
		}
		expect(await load()).toMatchObject({ started: false });
	});

	it('reports a failed generation, and permits a new one', async () => {
		await page.actions.startGame(makeEvent());
		answerAi(new Response('', { status: 500 }));
		await vi.waitFor(async () => expect(await load()).toMatchObject({ generationFailed: true }));
		await page.actions.newGame(makeEvent());
		expect(await load()).toMatchObject({ generating: true, generationFailed: false });
		answerAi(aiResponse());
		await vi.waitFor(async () => expect(await load()).toMatchObject({ started: true }));
	});

	it('writes the cause of a failure to the log without its text', async () => {
		const log = vi.mocked(console.error);
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('secret', {
				cause: Object.assign(new Error('x'), { code: 'ECONNRESET' })
			});
		});
		await page.actions.startGame(makeEvent());
		await vi.waitFor(async () => expect(await load()).toMatchObject({ generationFailed: true }));
		expect(log.mock.calls.join()).toContain('TypeError cause=(Error code=ECONNRESET)');
		expect(log.mock.calls.join()).not.toContain('secret');

		// The parser puts a part of the reply in its message.
		log.mockClear();
		const reply = JSON.stringify({ message: { content: '{"word": secret}' } });
		const send = vi.fn(async () => new Response(reply));
		vi.stubGlobal('fetch', send);
		await page.actions.startGame(makeEvent());
		await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(3));
		await vi.waitFor(async () => expect(await load()).toMatchObject({ generationFailed: true }));
		expect(send).toHaveBeenCalledTimes(3);
		expect(log.mock.calls.join()).toContain('AI returned malformed JSON cause=(SyntaxError)');
		expect(log.mock.calls.join()).not.toContain('secret');
	});

	it.each([
		['en-GB', 'English'],
		['nl-NL', 'Dutch'],
		['xx-XX', 'English']
	])('asks for a puzzle in the language of the cookie %s', async (locale, language) => {
		cookies.set('locale', locale);
		await startGame();
		const [, init] = vi.mocked(fetch).mock.calls[0];
		expect(init!.body).toContain(`clues must be in ${language}`);
	});

	const contentOf = (puzzle: unknown) =>
		JSON.stringify({ message: { content: JSON.stringify(puzzle) } });

	it.each([
		['is empty', '{}'],
		['has no JSON object', JSON.stringify({ message: { content: 'mushroom' } })],
		['has too few clues', contentOf({ ...PUZZLE, clues: ['a'] })],
		['has an empty clue', contentOf({ ...PUZZLE, clues: ['a', 'b', 'c', 'd', ' '] })],
		['has no word', contentOf({ ...PUZZLE, word: ' ' })],
		['has a clue with the answer', contentOf({ ...PUZZLE, clues: [...'abcd', 'A (Mushroom)'] })]
	])('asks the AI service again if its reply %s', async (_name, reply) => {
		await page.actions.startGame(makeEvent());
		answerAi(new Response(reply));
		await vi.waitFor(() => expect(answers).toHaveLength(2));
		answerAi(aiResponse());
		await vi.waitFor(async () => expect(await load()).toMatchObject({ started: true }));
	});

	it.each([
		['expired', () => patchState({ createdAt: Date.now() - PINPOINT_LIFETIME_MS - 1 })],
		['invalid', () => patchState({ clues: null })]
	])('starts again if the saved game is %s', async (_name, change) => {
		await startGame();
		await change();
		await guess(PUZZLE.word);
		expect(await load()).toMatchObject({ started: false });
		await startGame();
		expect(await load()).toMatchObject({ started: true, solved: false });
	});
});

describe('end of a Pinpoint game', () => {
	it('deletes the saved game', async () => {
		await startGame();
		await page.actions.pausePlaying(makeEvent());
		expect(await load()).toMatchObject({ started: false });
		expect(await db.select().from(gameStates)).toEqual([]);
	});

	it.each([
		['stops the game', () => page.actions.pausePlaying(makeEvent())],
		[
			'deletes all data',
			async () => {
				forgetPlayer(uid);
				await deleteUser(uid);
			}
		]
	])('does not store a puzzle if the visitor %s during the generation', async (_name, stop) => {
		await page.actions.startGame(makeEvent());
		await stop();
		// A request of an old tab can create the same user again.
		await db.insert(users).values({ id: uid }).onConflictDoNothing();
		const response = aiResponse();
		const read = vi.spyOn(response, 'text');
		answerAi(response);
		await vi.waitFor(() => expect(read).toHaveBeenCalled());
		await new Promise((resolve) => setTimeout(resolve, 50));

		expect(await load()).toEqual({ started: false, generating: false, generationFailed: false });
		expect(await db.select().from(gameStates)).toEqual([]);
	});

	it('does not show an error for a generation that fails after the end of the game', async () => {
		await page.actions.startGame(makeEvent());
		await page.actions.pausePlaying(makeEvent());
		answerAi(new Response('', { status: 500 }));
		await vi.waitFor(() => expect(console.info).toHaveBeenCalledTimes(2));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(await load()).toMatchObject({ generationFailed: false });
	});
});

describe('Pinpoint queue', () => {
	const FAILURE = () => new Response('', { status: 500 });

	/** Start a game as a new visitor. */
	async function startAsNewVisitor() {
		locals = { uid: crypto.randomUUID() };
		cookies = new Map();
		const visitor = { locals, cookies };
		return { ...visitor, reply: await page.actions.startGame(makeEvent()) };
	}
	const countUsers = async () => (await db.select().from(users)).length;

	it('limits the AI requests, and then starts the generations that wait', async () => {
		Object.assign(env, { PINPOINT_MAX_CONCURRENT: '2', PINPOINT_MAX_QUEUE: '3' });
		const visitors = [];
		for (let i = 0; i < 5; i += 1) visitors.push(await startAsNewVisitor());
		expect(visitors.map(({ reply }) => reply)).toEqual(Array(5).fill(undefined));
		expect(visitors.every((visitor) => visitor.cookies.get('uid') === visitor.locals.uid)).toBe(
			true
		);
		expect(fetch).toHaveBeenCalledTimes(2);

		// The queue is full. The visitor gets a message, and no user and no cookie.
		const usersBefore = await countUsers();
		const rejected = await startAsNewVisitor();
		expect(rejected.reply).toMatchObject({ status: 503, data: { queueFull: true } });
		expect(rejected.cookies.size).toBe(0);
		expect(await countUsers()).toBe(usersBefore);

		// A visitor in the queue can ask again, and keeps the same place.
		locals = visitors[4].locals;
		expect(await page.actions.newGame(makeEvent())).toBeUndefined();
		expect(await load()).toMatchObject({ generating: true });

		// A visitor who stops leaves the queue.
		locals = visitors[2].locals;
		await page.actions.pausePlaying(makeEvent());

		for (let done = 0; done < 4; done += 1) {
			await vi.waitFor(() => expect(answers.length).toBeGreaterThan(done));
			expect(answers.length - done).toBeLessThanOrEqual(2);
			answers[done](done % 2 ? FAILURE() : aiResponse());
		}
		const results = [];
		for (const visitor of visitors) {
			locals = visitor.locals;
			await vi.waitFor(async () => expect(await load()).toMatchObject({ generating: false }));
			const { started, generationFailed } = await load();
			results.push(started ? 'started' : generationFailed ? 'failed' : 'none');
		}
		expect(results).toEqual(['started', 'failed', 'none', 'started', 'failed']);
		expect(fetch).toHaveBeenCalledTimes(4);
	});

	it('uses the default limits for invalid values', async () => {
		Object.assign(env, { PINPOINT_MAX_CONCURRENT: '0', PINPOINT_MAX_QUEUE: '-1' });
		for (let i = 0; i < 12; i += 1) expect((await startAsNewVisitor()).reply).toBeUndefined();
		expect(fetch).toHaveBeenCalledTimes(2);
		expect((await startAsNewVisitor()).reply).toMatchObject({ status: 503 });
		for (let done = 0; done < 12; done += 1) {
			await vi.waitFor(() => expect(answers.length).toBeGreaterThan(done));
			answers[done](FAILURE());
		}
	});

	it('forgets a failure after some time', async () => {
		await page.actions.startGame(makeEvent());
		answerAi(FAILURE());
		await vi.waitFor(async () => expect(await load()).toMatchObject({ generationFailed: true }));
		const failed = locals;

		vi.spyOn(Date, 'now').mockReturnValue(Date.now() + FAILURE_LIFETIME_MS + 1000);
		await startAsNewVisitor();
		answerAi(FAILURE());
		await vi.waitFor(async () => expect(await load()).toMatchObject({ generationFailed: true }));
		locals = failed;
		expect(await load()).toMatchObject({ generationFailed: false });
	});
});
