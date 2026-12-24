import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseDockerignore } from './helpers/dockerignore';

const isInContext = parseDockerignore(readFileSync('.dockerignore', 'utf-8'));

/** The paths that a Dockerfile copies from the build context. */
function copySources(dockerfile: string): string[] {
	return readFileSync(dockerfile, 'utf-8')
		.split('\n')
		.filter((line) => line.startsWith('COPY ') && !line.includes('--from='))
		.flatMap((line) =>
			line
				.split(/\s+/)
				.slice(1, -1)
				.filter((argument) => !argument.startsWith('--'))
		)
		.map((source) => source.replace(/^\.\//, ''));
}

describe('Docker build context', () => {
	it.each([
		'.git',
		'.git/config',
		'.env',
		'.env.local',
		'.env.production',
		'runner/.env',
		'node_modules',
		'node_modules/svelte/package.json',
		'packages/example/node_modules/svelte/package.json',
		'build/index.js',
		'.svelte-kit/output/server/index.js'
	])('excludes %s', (path) => {
		expect(isInContext(path)).toBe(false);
	});

	it.each([
		'.env.example',
		'runner/.env.example',
		'svelte.config.js',
		'vite.config.ts',
		'tsconfig.json',
		'src/app.html',
		'src/app.css',
		'static/robots.txt',
		'scripts/download-geoip.js',
		'drizzle/meta/_journal.json'
	])('keeps %s', (path) => {
		expect(existsSync(path)).toBe(true);
		expect(isInContext(path)).toBe(true);
	});

	it.each(['Dockerfile', 'runner/Dockerfile'])('keeps each path that %s copies', (dockerfile) => {
		const sources = copySources(dockerfile);
		expect(sources.length).toBeGreaterThan(0);
		for (const source of sources) {
			expect(existsSync(source), source).toBe(true);
			expect(isInContext(source), source).toBe(true);
		}
	});
});
