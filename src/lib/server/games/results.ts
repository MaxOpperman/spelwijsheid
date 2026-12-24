import { and, count, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '../db';
import { gameResults, users } from '../db/schema';
import type { Transaction } from './store';

/** The largest value of the `integer` column `duration_ms`. This is more than 24 days. */
export const MAX_DURATION_MS = 2 ** 31 - 1;

export interface GameResult {
	/** The id of the game. It is also the id of the result row. */
	id: string;
	game: string;
	/** The variant of the game, for example the locale and the word length. */
	key: string;
	won: boolean;
	durationMs?: number;
	guessCount?: number;
}

/**
 * Record the end of a game and update the daily streak. The id of the game is the
 * primary key of the result, so the database permits only one result for each game.
 */
export async function recordResult(
	tx: Transaction,
	userId: string,
	{ id, game, key, won, durationMs, guessCount }: GameResult
): Promise<void> {
	const inserted = await tx
		.insert(gameResults)
		.values({
			id,
			userId,
			game,
			locale: key,
			won,
			durationMs: durationMs === undefined ? null : Math.min(durationMs, MAX_DURATION_MS),
			guessCount
		})
		.onConflictDoNothing({ target: gameResults.id })
		.returning({ id: gameResults.id });
	if (inserted.length > 0) await updateStreak(tx, userId);
}

/**
 * Maintain the daily play streak. Playing again on the same day is a no-op;
 * playing on the next calendar day extends the streak; any longer gap resets
 * it. `longestStreak` tracks the all-time best.
 */
async function updateStreak(tx: Transaction, userId: string): Promise<void> {
	const [user] = await tx
		.select({
			current: users.currentStreak,
			longest: users.longestStreak,
			last: users.lastStreakDate
		})
		.from(users)
		.where(eq(users.id, userId));

	const toDateStr = (d: Date) => d.toISOString().slice(0, 10);
	const today = new Date();
	const todayStr = toDateStr(today);
	if (user.last === todayStr) return; // already counted today

	const yesterdayStr = toDateStr(new Date(today.getTime() - 24 * 60 * 60 * 1000));
	const current = user.last === yesterdayStr ? user.current + 1 : 1;
	await tx
		.update(users)
		.set({
			currentStreak: current,
			longestStreak: Math.max(user.longest, current),
			lastStreakDate: todayStr
		})
		.where(eq(users.id, userId));
}

function resultsOf(userId: string, game: string, key?: string) {
	return and(
		eq(gameResults.userId, userId),
		eq(gameResults.game, game),
		key === undefined ? undefined : eq(gameResults.locale, key)
	);
}

export interface ResultTotals {
	key: string;
	played: number;
	won: number;
	/** The time values use only the won games that have a time. */
	bestTimeMs: number | null;
	totalTimeMs: number;
}

/** Calculate the totals for each variant of a game, or for one variant. */
export async function getTotals(
	userId: string,
	game: string,
	key?: string
): Promise<ResultTotals[]> {
	const { won, durationMs, locale } = gameResults;
	return db
		.select({
			key: locale,
			played: count(),
			won: sql`count(*) filter (where ${won})`.mapWith(Number),
			bestTimeMs: sql<number | null>`min(${durationMs}) filter (where ${won})`,
			totalTimeMs: sql`coalesce(sum(${durationMs}) filter (where ${won}), 0)`.mapWith(Number)
		})
		.from(gameResults)
		.where(resultsOf(userId, game, key))
		.groupBy(locale);
}

/** Calculate the current and the longest series of won games without a loss. */
export async function getWinStreaks(
	userId: string,
	game: string,
	key: string
): Promise<{ current: number; max: number }> {
	// The number of losses until each game identifies the series of that game.
	const { won, createdAt, id } = gameResults;
	const ordered = db
		.select({
			won,
			losses:
				sql<number>`count(*) filter (where not ${won}) over (order by ${createdAt}, ${id})`.as(
					'losses'
				)
		})
		.from(gameResults)
		.where(resultsOf(userId, game, key))
		.as('ordered');
	const wins = sql`count(*) filter (where ${ordered.won})`;
	const [streaks] = await db
		.select({
			current: wins.mapWith(Number),
			max: sql`max(${wins}) over ()`.mapWith(Number)
		})
		.from(ordered)
		.groupBy(ordered.losses)
		.orderBy(desc(ordered.losses))
		.limit(1);
	return streaks ?? { current: 0, max: 0 };
}

/**
 * Count the won games for each number of guesses. The results from before the
 * column `guess_count` have no number of guesses, so they are not in the counts.
 */
export async function getGuessDistribution(
	userId: string,
	game: string,
	key: string
): Promise<Record<number, number>> {
	const { guessCount, won } = gameResults;
	const rows = await db
		.select({ guesses: guessCount, games: count() })
		.from(gameResults)
		.where(and(resultsOf(userId, game, key), eq(won, true), isNotNull(guessCount)))
		.groupBy(guessCount);
	return Object.fromEntries(rows.map(({ guesses, games }) => [guesses, games]));
}
