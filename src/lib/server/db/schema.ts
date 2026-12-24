import {
	pgTable,
	uuid,
	text,
	boolean,
	integer,
	real,
	date,
	timestamp,
	jsonb,
	primaryKey,
	index
} from 'drizzle-orm/pg-core';

/**
 * A person, potentially spanning several `users` instances (browsers, devices,
 * cookie resets) that were heuristically coupled. Holds canonical shared
 * preferences that propagate to strong-match members. Only created/maintained
 * with analytics consent.
 */
export const identities = pgTable('identities', {
	id: uuid('id').primaryKey().defaultRandom(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	lastMatchedAt: timestamp('last_matched_at', { withTimezone: true }).notNull().defaultNow(),

	// Canonical shared preferences (null until a member sets them).
	darkMode: boolean('dark_mode'),
	locale: text('locale'),
	reducedMotion: boolean('reduced_motion'),
	highContrast: boolean('high_contrast'),
	soundEnabled: boolean('sound_enabled'),
	prefsUpdatedAt: timestamp('prefs_updated_at', { withTimezone: true })
});

/**
 * One row per visitor, keyed by the UUID stored in the `uid` cookie.
 *
 * Functional fields (preferences, consent state, streaks) are always stored.
 * Analytics fields are stored only with analytics consent. The list of analytics
 * fields is `ANALYTICS_FIELDS` in `../analytics-fields.ts`. Add each new
 * analytics column to that list. If not, withdrawal and expiry do not delete it.
 */
export const users = pgTable('users', {
	id: uuid('id').primaryKey().defaultRandom(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	lastSeen: timestamp('last_seen', { withTimezone: true }).notNull().defaultNow(),

	// Functional preferences (essential — stored without analytics consent)
	darkMode: boolean('dark_mode').notNull().default(false),
	locale: text('locale'),
	timezone: text('timezone'),
	reducedMotion: boolean('reduced_motion').notNull().default(false),
	highContrast: boolean('high_contrast').notNull().default(false),
	soundEnabled: boolean('sound_enabled').notNull().default(true),
	onboardingCompleted: boolean('onboarding_completed').notNull().default(false),

	// Consent state
	consentFunctional: boolean('consent_functional').notNull().default(false),
	consentAnalytics: boolean('consent_analytics').notNull().default(false),
	consentUpdatedAt: timestamp('consent_updated_at', { withTimezone: true }),
	consentVersion: text('consent_version'),

	// The daily retention task deletes the analytics data after this date.
	dataRetentionExpiresAt: timestamp('data_retention_expires_at', { withTimezone: true }),

	// Play streak (functional: a game feature, stored without analytics consent)
	currentStreak: integer('current_streak').notNull().default(0),
	longestStreak: integer('longest_streak').notNull().default(0),
	lastStreakDate: date('last_streak_date'),

	// Engagement (only stored with analytics consent)
	visitCount: integer('visit_count').notNull().default(0),
	lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
	referrer: text('referrer'),

	// Analytics (only stored with analytics consent)
	ip: text('ip'),
	isp: text('isp'),
	asn: integer('asn'),
	// Location: never more precise than the country and the region.
	continent: text('continent'),
	continentCode: text('continent_code'),
	euMember: boolean('eu_member'),
	country: text('country'),
	region: text('region'),
	regionCode: text('region_code'),
	registeredCountry: text('registered_country'),
	browser: text('browser'),
	browserVersion: text('browser_version'),
	os: text('os'),
	osVersion: text('os_version'),
	deviceType: text('device_type'),
	deviceVendor: text('device_vendor'),
	deviceModel: text('device_model'),
	cpuArch: text('cpu_arch'),
	osPlatformVersion: text('os_platform_version'),
	browserFullVersion: text('browser_full_version'),
	dpr: real('dpr'),
	colorDepth: integer('color_depth'),
	languageHeader: text('language_header'),
	colorScheme: text('color_scheme'),
	screenW: integer('screen_w'),
	screenH: integer('screen_h'),
	viewportW: integer('viewport_w'),
	viewportH: integer('viewport_h'),
	pointerCoarse: boolean('pointer_coarse'),
	hoverNone: boolean('hover_none'),
	cpuCores: integer('cpu_cores'),
	deviceMemory: real('device_memory'),
	connectionType: text('connection_type'),
	connectionEffectiveType: text('connection_effective_type'),
	connectionDownlink: real('connection_downlink'),

	// Cross-instance coupling (heuristic, analytics-gated)
	identityId: uuid('identity_id').references(() => identities.id, { onDelete: 'set null' }),
	fingerprintHash: text('fingerprint_hash'),
	matchConfidence: text('match_confidence')
});

/**
 * Persisted per-game state, replacing the old per-game cookies / localStorage.
 * Keyed by (user, game, locale) so a user keeps independent progress per locale.
 */
export const gameStates = pgTable(
	'game_states',
	{
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		game: text('game').notNull(),
		locale: text('locale').notNull().default(''),
		state: jsonb('state').notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [primaryKey({ columns: [table.userId, table.game, table.locale] })]
);

/**
 * One row per finished game. The statistics of all games come from this table.
 * The app uses the id of the game as `id`, so a game can have only one result.
 */
export const gameResults = pgTable(
	'game_results',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		game: text('game').notNull(),
		locale: text('locale').notNull().default(''),
		won: boolean('won').notNull(),
		durationMs: integer('duration_ms'),
		// Null for games without guesses, and for results from before this column.
		guessCount: integer('guess_count'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index('game_results_user_game_idx').on(table.userId, table.game, table.locale)]
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Identity = typeof identities.$inferSelect;
export type NewIdentity = typeof identities.$inferInsert;
export type GameStateRow = typeof gameStates.$inferSelect;
export type GameResultRow = typeof gameResults.$inferSelect;
