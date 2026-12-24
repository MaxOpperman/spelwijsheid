// Fails if a package has a high-severity advisory without a valid exception.
// It examines all packages, because the build bundles devDependencies into the server.
// See "Dependency audit" in README.md.
import { spawnSync } from 'child_process';
import { readFileSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';

const EXCEPTIONS_PATH = fileURLToPath(new URL('../.github/audit-exceptions.json', import.meta.url));
const MAX_EXCEPTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
// Each other severity, also an unknown one, needs an exception.
const PERMITTED_SEVERITIES = ['info', 'low', 'moderate'];

/**
 * @typedef {{ id: string, package: string, reason: string, expires: string }} AuditException
 * `expires` is the last day (UTC) on which the exception applies.
 */

/**
 * Returns the reason that an exception does not apply, or null if it applies.
 * @param {AuditException} exception
 * @param {Date} now
 */
function findExceptionProblem({ reason, expires }, now) {
	if (!reason?.trim()) return 'the exception has no reason';
	const start = Date.parse(`${expires}T00:00:00Z`);
	if (Number.isNaN(start)) return 'the exception has no valid expiry date';
	if (now.getTime() >= start + DAY_MS) return `the exception expired after ${expires}`;
	if (start - now.getTime() > MAX_EXCEPTION_DAYS * DAY_MS) {
		return `the exception applies for more than ${MAX_EXCEPTION_DAYS} days`;
	}
	return null;
}

/**
 * Compares the output of `pnpm audit --json` with the exceptions.
 * @param {any} report
 * @param {AuditException[]} exceptions
 * @param {Date} now
 * @returns {{ failures: string[], accepted: string[] }}
 */
export function evaluateAudit(report, exceptions, now) {
	// Without this check, a registry error would look like a report without advisories.
	if (!report?.advisories) {
		throw new Error(`The audit gave no report: ${JSON.stringify(report?.error ?? report)}`);
	}
	/** @type {string[]} */
	const failures = [];
	/** @type {string[]} */
	const accepted = [];
	for (const advisory of Object.values(report.advisories)) {
		if (PERMITTED_SEVERITIES.includes(advisory.severity)) continue;
		const { github_advisory_id: id, module_name: name } = advisory;
		const line = `${advisory.severity}: ${name} ${id}: ${advisory.title}`;
		const exception = exceptions.find((item) => item.id === id && item.package === name);
		const problem = exception ? findExceptionProblem(exception, now) : 'there is no exception';
		if (problem) failures.push(`${line} (${problem})`);
		else accepted.push(`${line} (exception until ${exception?.expires})`);
	}
	return { failures, accepted };
}

function main() {
	// pnpm also exits with a code that is not 0 for low-severity advisories. Use only the report.
	const { stdout, error } = spawnSync('pnpm', ['audit', '--json'], {
		encoding: 'utf-8',
		maxBuffer: 64 * 1024 * 1024
	});
	if (error) throw error;
	const exceptions = JSON.parse(readFileSync(EXCEPTIONS_PATH, 'utf-8'));
	const { failures, accepted } = evaluateAudit(JSON.parse(stdout), exceptions, new Date());
	for (const line of accepted) console.log(`Accepted: ${line}`);
	for (const line of failures) console.error(`Failed: ${line}`);
	if (failures.length > 0) process.exitCode = 1;
	else console.log('✓ No high-severity advisory without a valid exception.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main();
}
