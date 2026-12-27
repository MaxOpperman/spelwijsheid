import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'url';

export default defineConfig({
	resolve: {
		alias: {
			$lib: fileURLToPath(new URL('./src/lib', import.meta.url))
		}
	},
	test: {
		environment: 'node',
		globals: true,
		include: ['test/**/*.spec.ts'],
		// Each integration test file starts a PGlite database. This is slow on a busy computer.
		hookTimeout: 60_000,
		testTimeout: 30_000,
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
				statements: 53,
				branches: 58,
				functions: 46,
				lines: 55
			}
		}
	}
});
