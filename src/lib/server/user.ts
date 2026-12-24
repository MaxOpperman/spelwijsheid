import { randomUUID } from 'crypto';
import { and, eq, lte } from 'drizzle-orm';
import { db } from './db';
import { users, type User } from './db/schema';
import { LAST_SEEN_INTERVAL_MS } from './session';
import { isUuid } from './uuid';

/** Get a user by id. The id must be a UUID. */
export async function findUser(
	id: string,
	executor: Pick<typeof db, 'select'> = db
): Promise<User | undefined> {
	const [user] = await executor.select().from(users).where(eq(users.id, id)).limit(1);
	return user;
}

/**
 * Fetch a user by id, or create a fresh one if it does not exist.
 * The id comes from the `uid` cookie.
 */
export async function getOrCreateUser(
	id: string | undefined,
	executor: Pick<typeof db, 'select' | 'insert'> = db,
	initial: Partial<Pick<User, 'darkMode'>> = {}
): Promise<User> {
	// Ignore missing or malformed cookie values: querying/inserting a non-UUID
	// against the `uuid` column would make Postgres throw and 500 the request.
	const validId = isUuid(id) ? id : undefined;
	if (validId) {
		const existing = await findUser(validId, executor);
		if (existing) return existing;
	}
	// Either no cookie or the id is unknown/invalid — create a new record.
	// Generate the id in app code so both branches insert an explicit value.
	const newId = validId ?? randomUUID();
	const inserted = await executor
		.insert(users)
		.values({ ...initial, id: newId })
		.onConflictDoNothing()
		.returning();

	if (inserted.length > 0) {
		return inserted[0];
	}
	// Conflict raced with another request; read it back.
	return (await findUser(newId, executor))!;
}

/**
 * Store the time of the last visit, if the stored time is older than the interval. The
 * database checks the time again, because simultaneous requests load the same user.
 */
export async function touchLastSeen(user: User, now = new Date()): Promise<void> {
	const limit = new Date(now.getTime() - LAST_SEEN_INTERVAL_MS);
	if (user.lastSeen > limit) return;
	await db
		.update(users)
		.set({ lastSeen: now })
		.where(and(eq(users.id, user.id), lte(users.lastSeen, limit)));
}
