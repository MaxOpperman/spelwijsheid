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
			// AGENTS.md requires 100%. Do not decrease a threshold.
			// See "Coverage" in README.md.
			thresholds: {
				statements: 100,
				branches: 100,
				functions: 100,
				lines: 100
			}
		}
	}
});
