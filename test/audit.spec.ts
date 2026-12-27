import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { evaluateAudit } from '../scripts/audit.js';

const NOW = new Date('2026-12-24T12:00:00Z');
const advisory = (severity: string, id = 'GHSA-1', name = 'bundled') => ({
	severity,
	github_advisory_id: id,
	module_name: name,
	title: 'A defect'
});
const report = (...advisories: object[]) => ({ advisories: { ...advisories } });
const exception = {
	id: 'GHSA-1',
	package: 'bundled',
	reason: 'The app does not use this function.',
	expires: '2027-01-31'
};

describe('evaluateAudit', () => {
	it('accepts a report without high-severity advisories', () => {
		const result = evaluateAudit(
			report(advisory('info'), advisory('low'), advisory('moderate')),
			[],
			NOW
		);
		expect(result).toEqual({ failures: [], accepted: [] });
	});

	it.each(['high', 'critical', 'unknown'])('rejects a severity of "%s"', (severity) => {
		const { failures } = evaluateAudit(report(advisory(severity)), [], NOW);
		expect(failures).toEqual([`${severity}: bundled GHSA-1: A defect (there is no exception)`]);
	});

	it('accepts an advisory with a valid exception, but not a different one', () => {
		const { failures, accepted } = evaluateAudit(
			report(advisory('high'), advisory('high', 'GHSA-2'), advisory('high', 'GHSA-1', 'other')),
			[exception],
			NOW
		);
		expect(accepted).toEqual(['high: bundled GHSA-1: A defect (exception until 2027-01-31)']);
		expect(failures).toHaveLength(2);
	});

	it('applies an exception until the end of its last day', () => {
		const failuresAt = (now: string) =>
			evaluateAudit(report(advisory('high')), [exception], new Date(now)).failures;
		expect(failuresAt('2027-01-31T23:59:59Z')).toEqual([]);
		expect(failuresAt('2027-02-01T00:00:00Z')).toEqual([
			expect.stringContaining('the exception expired after 2027-01-31')
		]);
	});

	it.each([
		['no reason', { reason: ' ' }, 'no reason'],
		['a missing reason', { reason: undefined }, 'no reason'],
		['an incorrect date', { expires: 'never' }, 'no valid expiry date'],
		['a missing date', { expires: undefined }, 'no valid expiry date'],
		['a date after more than 90 days', { expires: '2027-03-25' }, 'more than 90 days']
	])('rejects an exception with %s', (_name, change, problem) => {
		const changed = { ...exception, ...change } as typeof exception;
		const { failures } = evaluateAudit(report(advisory('high')), [changed], NOW);
		expect(failures).toEqual([expect.stringContaining(problem)]);
	});

	it.each([{ error: { code: 'ERR_PNPM_AUDIT_BAD_RESPONSE' } }, {}, null])(
		'does not accept the output %j as a report',
		(output) => {
			expect(() => evaluateAudit(output, [], NOW)).toThrow('The audit gave no report');
		}
	);
});

describe('audit command', () => {
	let directory: string;
	beforeEach(() => {
		directory = mkdtempSync(join(tmpdir(), 'audit-'));
	});
	afterEach(() => rmSync(directory, { recursive: true, force: true }));

	/** Runs the command with a replacement for pnpm that gives this output and exit code 1. */
	function audit(output: string) {
		writeFileSync(join(directory, 'report.json'), output);
		const pnpm = join(directory, 'pnpm');
		writeFileSync(
			pnpm,
			`#!/bin/bash
[[ "$*" == "audit --json" ]] && cat "${directory}/report.json"
exit 1
`
		);
		chmodSync(pnpm, 0o755);
		return spawnSync(process.execPath, ['scripts/audit.js'], {
			encoding: 'utf-8',
			env: { PATH: `${directory}:${process.env.PATH}` }
		});
	}

	it('passes if there are only low-severity advisories', () => {
		const { status, stdout } = audit(JSON.stringify(report(advisory('low'))));
		expect(stdout).toContain('No high-severity advisory');
		expect(status).toBe(0);
	});

	it('fails for a vulnerable bundled package', () => {
		const { status, stderr } = audit(JSON.stringify(report(advisory('high'))));
		expect(stderr).toContain('Failed: high: bundled GHSA-1');
		expect(status).toBe(1);
	});

	it.each(['', '{"error":{"code":"ERR"}}'])('fails for the output "%s"', (output) => {
		expect(audit(output).status).toBe(1);
	});

	it('fails if pnpm is not available', () => {
		const { status } = spawnSync(process.execPath, ['scripts/audit.js'], {
			env: { PATH: directory }
		});
		expect(status).toBe(1);
	});
});

describe('exception for GHSA-3r8g-jcqq-3p5j', () => {
	it('is correct, because the app does not use remote functions', () => {
		const files = readdirSync('src', { recursive: true, encoding: 'utf-8' });
		expect(files.filter((file) => /\.remote\.[jt]s$/.test(file))).toEqual([]);
		expect(readFileSync('svelte.config.js', 'utf-8')).not.toContain('remoteFunctions');
	});
});
