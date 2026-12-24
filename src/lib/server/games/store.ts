import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { gameStates, users } from '../db/schema';
import { isRecord, type Fields } from './validate';

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The state format of one game. Each game has its own schema and its own rules.
 *
 * The store adds `version` to each state that it writes. A state without a
 * version has an old format. If you change a format, increase the version and
 * read the previous format in `parseOld`.
 */
export interface StateSchema<S extends object> {
	game: string;
	version: number;
	/** All permitted variants. They limit the number of states that one user can have. */
	keys: readonly string[];
	/** The largest state as JSON. A request body for this game has the same limit. */
	maxBytes: number;
	/** Check a state of the current version. The result is null if it is not valid. */
	parse(value: Fields): S | null;
	/** Convert a state without a version. The result is null if it is not readable. */
	parseOld(value: unknown): S | null;
}

/** Check a new state and its size. The result is null if it is not valid. */
export function parseState<S extends object>(schema: StateSchema<S>, value: Fields): S | null {
	const state = schema.parse(value);
	return state && Buffer.byteLength(JSON.stringify(state)) <= schema.maxBytes ? state : null;
}

export type SavedState<S> =
	{ status: 'valid'; state: S } | { status: 'none' } | { status: 'invalid' };

/**
 * Do the work of one player request in one transaction. The transaction locks
 * the row of the user. Thus, simultaneous requests of one player run one after
 * the other, also if the player has no saved game. Use only `tx` in `work`: a
 * query on a second connection does not see the changes, and can wait forever.
 */
export async function playerTransaction<T>(
	userId: string,
	work: (tx: Transaction) => Promise<T>
): Promise<T> {
	return db.transaction(async (tx) => {
		await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
		return work(tx);
	});
}

function rowOf(userId: string, game: string, key: string) {
	return and(eq(gameStates.userId, userId), eq(gameStates.game, game), eq(gameStates.locale, key));
}

/**
 * Read and check a saved state. The function stores an old format again in the
 * current format, so the conversion of a game occurs only one time.
 *
 * An invalid state stays in the database until the game writes a new state.
 */
export async function readState<S extends object>(
	tx: Transaction,
	userId: string,
	schema: StateSchema<S>,
	key = ''
): Promise<SavedState<S>> {
	const [row] = await tx
		.select({ value: gameStates.state })
		.from(gameStates)
		.where(rowOf(userId, schema.game, key));
	if (!row) return { status: 'none' };

	const { value } = row;
	const isVersioned = isRecord(value) && 'version' in value;
	let state: S | null;
	if (isVersioned) {
		state = value.version === schema.version ? schema.parse(value) : null;
	} else {
		state = schema.parseOld(value);
	}

	if (!state) {
		console.warn(`[games] A saved state of ${schema.game} is not valid. The game starts again.`);
		return { status: 'invalid' };
	}
	if (!isVersioned) await writeState(tx, userId, schema, state, key);
	return { status: 'valid', state };
}

/** Check and store a state. An invalid state is a defect in the game, so it throws. */
export async function writeState<S extends object>(
	tx: Transaction,
	userId: string,
	schema: StateSchema<S>,
	state: S,
	key = ''
): Promise<void> {
	const parsed = parseState(schema, { ...state } as Fields);
	if (!parsed || !schema.keys.includes(key))
		throw new Error(`The new state of ${schema.game} is not valid.`);

	const change = { state: { version: schema.version, ...parsed }, updatedAt: new Date() };
	await tx
		.insert(gameStates)
		.values({ userId, game: schema.game, locale: key, ...change })
		.onConflictDoUpdate({
			target: [gameStates.userId, gameStates.game, gameStates.locale],
			set: change
		});
}

export async function clearState(
	tx: Transaction,
	userId: string,
	game: string,
	key = ''
): Promise<void> {
	await tx.delete(gameStates).where(rowOf(userId, game, key));
}
