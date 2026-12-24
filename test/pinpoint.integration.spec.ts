import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { gameStates, users } from '../src/lib/server/db/schema';
import { createMigratedDb } from './helpers/db';
import { createDbProxy } from './helpers/db-mock';

const { dbProxy, setReal } = createDbProxy();
vi.mock('$lib/server/db', () => ({ db: dbProxy }));
vi.mock('../src/lib/server/db', () => ({ db: dbProxy }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('$app/paths', () => ({ base: '' }));

const page = await import('../src/routes/pinpoint/+page.server');
const { forgetPlayer } = await import('../src/routes/pinpoint/logic');
const { deleteUser } = await import('../src/lib/server/data-lifecycle');
const { PINPOINT_LIFETIME_MS } = await import('../src/lib/server/session');

const PUZZLE = { word: 'mushroom', clues: ['Enoki', 'Oyster', 'Shiitake', 'Button', 'Portobello'] };

let client: PGlite;
let db: Awaited<ReturnType<typeof createMigratedDb>>['db'];
let uid: string;
/** Send the answer of the AI service. The test controls when the generation ends. */
let answerAi: (response: Response) => void;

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
	[{ id: uid }] = await db.insert(users).values({}).returning();
	for (const method of ['info', 'warn', 'error'] as const) {
		vi.spyOn(console, method).mockImplementation(() => {});
	}
	vi.stubGlobal(
		'fetch',
		vi.fn(() => new Promise<Response>((resolve) => (answerAi = resolve)))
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
		locals: { uid },
		cookies: { get: () => undefined },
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
		await guess('tree');
		await page.actions.guess(makeEvent());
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
