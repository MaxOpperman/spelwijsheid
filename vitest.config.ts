import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'url';

export default defineConfig({
	test: {
		projects: [
			{
				resolve: {
					alias: {
						$lib: fileURLToPath(new URL('./src/lib', import.meta.url))
					}
				},
				test: {
					name: 'node',
					environment: 'node',
					globals: true,
					include: ['test/**/*.spec.ts'],
					exclude: ['test/components/**'],
					// Each integration test file starts a PGlite database. This is slow on a busy computer.
					hookTimeout: 60_000,
					testTimeout: 30_000
				}
			},
			{
				plugins: [sveltekit()],
				// Use the browser build of Svelte, because the tests mount components.
				resolve: { conditions: ['browser'] },
				test: {
					name: 'components',
					environment: 'jsdom',
					globals: true,
					include: ['test/components/**/*.spec.ts']
				}
			}
		],
		coverage: {
			provider: 'v8',
			// Measure all TypeScript logic, also the files that no test imports.
			// Component and e2e tests cover the Svelte markup.
			include: ['src/**/*.ts'],
			reporter: ['text', 'json-summary', 'html'],
			reportOnFailure: true,
			// The thresholds must only increase. The target is 100% (AGENTS.md).
			// See "Coverage" in README.md before you change them.
			thresholds: {
				statements: 94,
				branches: 92,
				functions: 96,
				lines: 94
			}
		}
	}
});
