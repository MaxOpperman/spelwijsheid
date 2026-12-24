import { eq } from 'drizzle-orm';
import { ANALYTICS_RESET } from './analytics-fields';
import { deleteEmptyIdentities } from './data-lifecycle';
import { db } from './db';
import { users } from './db/schema';
import { CONSENT_VERSION, DATA_RETENTION_DAYS } from './session';

const DAY_MS = 24 * 60 * 60 * 1000;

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
