import { applyRetention } from './data-lifecycle';
import { describeError } from './log';

/** Two runs each day, so one failed run does not break the daily rule. */
export const RETENTION_INTERVAL_MS = 12 * 60 * 60 * 1000;

async function run(): Promise<void> {
	try {
		const { expired, inactive, identities } = await applyRetention();
		console.log(
			`Retention task: ${expired} expired, ${inactive} inactive, ${identities} empty identities.`
		);
	} catch (error) {
		// The next run tries again.
		console.error(`Retention task failed: ${describeError(error)}`);
	}
}

/**
 * Run the retention task now, and then at a fixed interval in this process.
 * Returns a function that stops the schedule.
 */
export function startRetentionSchedule(): () => void {
	void run();
	const timer = setInterval(run, RETENTION_INTERVAL_MS);
	// The timer must not prevent the shutdown of the server.
	timer.unref();
	return () => clearInterval(timer);
}
