import { and, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { computeFingerprint, type FingerprintSignals } from './analytics';
import { withConsent } from './analytics-fields';
import { deleteEmptyIdentities } from './data-lifecycle';
import { db } from './db';
import { identities, users, type User } from './db/schema';
import { applyIdentityPreferences } from './preferences';
import { scoreSimilarity } from './similarity';

/*
 * Cross-instance coupling (heuristic, only with analytics consent)
 *
 * Multiple `users` rows (different browsers, devices, cookie resets) that look
 * like the same person are grouped under a shared `identities` row.
 *
 * Matching uses a weighted similarity score over all available signals.
 * Missing signals on either side are excluded from both numerator and
 * denominator so they never penalise a session that has not yet sent all data.
 * A time-proximity bonus rewards sessions that are active at the same time,
 * since that raises the probability of being the same person on different
 * devices or a recent cookie reset.
 *
 * Candidates are fetched by fingerprint hash or IP to keep the pool
 * small. The best-scoring candidate wins.
 *
 * Thresholds:  ≥ 0.90 → strong (preferences propagate)
 *              ≥ 0.50 → weak   (grouped but no pref sync)
 */

const STRONG_THRESHOLD = 0.9;
const WEAK_THRESHOLD = 0.5;
/** Candidate pool: sessions active within this many days. */
const CANDIDATE_WINDOW_DAYS = 90;
/** Maximum candidates to score per call. */
const CANDIDATE_LIMIT = 50;

function fingerprintSignalsOf(u: User): FingerprintSignals {
	return {
		os: u.os,
		osVersion: u.osVersion,
		browser: u.browser,
		browserVersion: u.browserVersion,
		deviceType: u.deviceType,
		deviceVendor: u.deviceVendor,
		deviceModel: u.deviceModel,
		cpuArch: u.cpuArch,
		cpuCores: u.cpuCores,
		deviceMemory: u.deviceMemory,
		screenW: u.screenW,
		screenH: u.screenH,
		dpr: u.dpr,
		colorDepth: u.colorDepth,
		pointerCoarse: u.pointerCoarse,
		hoverNone: u.hoverNone,
		timezone: u.timezone,
		languageHeader: u.languageHeader,
		colorScheme: u.colorScheme
	};
}

/**
 * Recompute the fingerprint for a consented instance and couple it to the
 * best-matching identity using score-based similarity. No-op without consent.
 */
export async function coupleInstance(userId: string): Promise<void> {
	const [stored] = await db.select().from(users).where(withConsent(userId));
	if (!stored) return;
	const hash = computeFingerprint(fingerprintSignalsOf(stored));
	const [me] = await db
		.update(users)
		.set({ fingerprintHash: hash })
		.where(withConsent(userId))
		.returning();
	// The visitor can withdraw consent between the two statements.
	if (!me) return;

	// Candidate pool: sessions that share a fingerprint hash or IP and
	// were active within the lookback window. Bounded to keep scoring fast.
	const windowStart = new Date(Date.now() - CANDIDATE_WINDOW_DAYS * 86_400_000);
	const candidates = await db
		.select()
		.from(users)
		.where(
			and(
				ne(users.id, userId),
				eq(users.consentAnalytics, true),
				or(gte(users.lastActiveAt, windowStart), isNull(users.lastActiveAt)),
				or(
					hash ? eq(users.fingerprintHash, hash) : sql`false`,
					me.ip ? eq(users.ip, me.ip) : sql`false`
				)
			)
		)
		.orderBy(desc(users.lastActiveAt))
		.limit(CANDIDATE_LIMIT);

	// Score every candidate and pick the best.
	let bestScore = 0;
	let bestCandidate: User | null = null;
	for (const candidate of candidates) {
		const score = scoreSimilarity(me, candidate);
		if (score > bestScore) {
			bestScore = score;
			bestCandidate = candidate;
		}
	}

	const match: Match | null =
		bestCandidate && bestScore >= WEAK_THRESHOLD
			? { userId: bestCandidate.id, confidence: bestScore >= STRONG_THRESHOLD ? 'strong' : 'weak' }
			: null;
	await linkInstance(userId, match);
}

interface Match {
	userId: string;
	confidence: 'strong' | 'weak';
}

/**
 * Put a user in the identity of its match. Without a match, the user keeps its
 * identity or gets a new one.
 *
 * The transaction locks the two users before it changes them. Thus, a withdrawal
 * occurs fully before or fully after this function, and no identity stays without
 * members. The fixed lock sequence prevents a deadlock between two instances that
 * match each other.
 */
async function linkInstance(userId: string, match: Match | null): Promise<void> {
	await db.transaction(async (tx) => {
		const locked = await tx
			.select()
			.from(users)
			.where(
				and(
					inArray(users.id, match ? [userId, match.userId] : [userId]),
					eq(users.consentAnalytics, true)
				)
			)
			.orderBy(users.id)
			.for('update');
		const me = locked.find((row) => row.id === userId);
		if (!me) return;
		const other = locked.find((row) => row.id !== userId);

		const confidence = match && other ? match.confidence : me.matchConfidence;
		let identityId = other ? other.identityId : me.identityId;
		if (!identityId) {
			identityId = (await tx.insert(identities).values({}).returning())[0].id;
			if (other) {
				await tx
					.update(users)
					.set({ identityId, matchConfidence: confidence })
					.where(withConsent(other.id));
			}
		}

		await tx
			.update(users)
			.set({ identityId, matchConfidence: confidence })
			.where(withConsent(userId));
		await tx
			.update(identities)
			.set({ lastMatchedAt: new Date() })
			.where(eq(identities.id, identityId));
		if (me.identityId && me.identityId !== identityId) {
			await deleteEmptyIdentities(tx, me.identityId);
		}

		// On a strong match, sync canonical preferences between the instance and
		// its identity (seed identity if empty, otherwise adopt shared prefs).
		if (confidence === 'strong') {
			await applyIdentityPreferences(tx, me, identityId);
		}
	});
}
