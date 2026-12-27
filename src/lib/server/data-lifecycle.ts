import { and, eq, lt, lte, notExists, sql } from 'drizzle-orm';
import { db } from './db';
import { gameResults, gameStates, identities, users } from './db/schema';
import { ANALYTICS_RESET } from './analytics-fields';
import {
	CONSENT_VERSION,
	DATA_RETENTION_DAYS,
	INACTIVE_USER_DAYS,
	PINPOINT_LIFETIME_MS
} from './session';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The global connection or a transaction. */
type Executor = Pick<typeof db, 'select' | 'delete'>;

/**
 * Delete identities that have no members, and return their number. Without an
 * id, the function examines all identities.
 */
export async function deleteEmptyIdentities(executor: Executor, id?: string): Promise<number> {
	const members = executor
		.select({ one: sql`1` })
		.from(users)
		.where(eq(users.identityId, identities.id));
	const deleted = await executor
		.delete(identities)
		.where(and(id ? eq(identities.id, id) : undefined, notExists(members)))
		.returning({ id: identities.id });
	return deleted.length;
}

/**
 * Store a consent decision. A decision without analytics consent also deletes
 * all analytics data of the user in the same statement.
 */
export async function setConsent(
	id: string,
	consent: { functional: boolean; analytics: boolean }
): Promise<void> {
	const now = new Date();
	const decision = {
		consentFunctional: consent.functional,
		consentAnalytics: consent.analytics,
		consentUpdatedAt: now,
		consentVersion: CONSENT_VERSION
	};

	if (consent.analytics) {
		const dataRetentionExpiresAt = new Date(now.getTime() + DATA_RETENTION_DAYS * DAY_MS);
		await db
			.update(users)
			.set({ ...decision, dataRetentionExpiresAt })
			.where(eq(users.id, id));
		return;
	}

	await db.transaction(async (tx) => {
		const [before] = await tx
			.select({ identityId: users.identityId })
			.from(users)
			.where(eq(users.id, id))
			.for('update');
		await tx
			.update(users)
			.set({ ...ANALYTICS_RESET, ...decision, dataRetentionExpiresAt: null })
			.where(eq(users.id, id));
		if (before?.identityId) await deleteEmptyIdentities(tx, before.identityId);
	});
}

/** Delete a user. The foreign keys also delete the game states and the results. */
export async function deleteUser(id: string): Promise<void> {
	await db.transaction(async (tx) => {
		const [deleted] = await tx
			.delete(users)
			.where(eq(users.id, id))
			.returning({ identityId: users.identityId });
		if (deleted?.identityId) await deleteEmptyIdentities(tx, deleted.identityId);
	});
}

export interface RetentionResult {
	expired: number;
	inactive: number;
	identities: number;
}

/**
 * Apply the retention rules. Each step selects only the rows that break a rule,
 * so it is safe to run this function many times or in more than one process.
 */
export async function applyRetention(now = new Date()): Promise<RetentionResult> {
	// The consent applies only until the expiry date. Thus, this step also ends the
	// consent, and the banner asks the visitor again. If not, the next request
	// collects the same data again.
	const expired = await db
		.update(users)
		.set({
			...ANALYTICS_RESET,
			consentAnalytics: false,
			consentUpdatedAt: null,
			consentVersion: null,
			dataRetentionExpiresAt: null
		})
		.where(lte(users.dataRetentionExpiresAt, now))
		.returning({ id: users.id });

	// The app does not show a Pinpoint game after its lifetime. Without this step,
	// such a game would keep an inactive user.
	await db
		.delete(gameStates)
		.where(
			and(
				eq(gameStates.game, 'pinpoint'),
				lt(gameStates.updatedAt, new Date(now.getTime() - PINPOINT_LIFETIME_MS))
			)
		);

	const inactive = await db
		.delete(users)
		.where(
			and(
				eq(users.consentAnalytics, false),
				lt(users.lastSeen, new Date(now.getTime() - INACTIVE_USER_DAYS * DAY_MS)),
				notExists(
					db
						.select({ one: sql`1` })
						.from(gameStates)
						.where(eq(gameStates.userId, users.id))
				),
				notExists(
					db
						.select({ one: sql`1` })
						.from(gameResults)
						.where(eq(gameResults.userId, users.id))
				)
			)
		)
		.returning({ id: users.id });

	return {
		expired: expired.length,
		inactive: inactive.length,
		identities: await deleteEmptyIdentities(db)
	};
}
