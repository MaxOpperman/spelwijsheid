-- The app now calculates the statistics from "game_results". These rows held a
-- second copy of the same totals. Each action that wrote one of these rows also
-- wrote a result, so the played, won, time, and streak values stay available.
DELETE FROM "game_states" WHERE "game" IN (
	'wordle-stats',
	'wordle-impossible-stats',
	'wordle-impossible-lastrec',
	'queens-leaderboard'
);--> statement-breakpoint
-- Queens had a second row for the time values. Put them together with the board.
-- The app converts the result to the current format when it reads the game.
UPDATE "game_states" AS "game" SET
	"state" = jsonb_build_object('game', "game"."state", 'meta', "meta"."state")
FROM "game_states" AS "meta"
WHERE "game"."game" = 'queens'
	AND "meta"."game" = 'queens-meta'
	AND "meta"."user_id" = "game"."user_id"
	AND "meta"."locale" = "game"."locale";--> statement-breakpoint
DELETE FROM "game_states" WHERE "game" = 'queens-meta';
