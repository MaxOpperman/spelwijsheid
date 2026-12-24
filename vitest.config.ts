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
				statements: 36,
				branches: 44,
				functions: 33,
				lines: 36
			}
		}
	}
});
