import { readdirSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/** The modules that each module imports. The paths start at `src/`. */
type ImportGraph = Map<string, string[]>;

const files = readdirSync('src', { recursive: true, encoding: 'utf-8' })
	.map((file) => file.replaceAll('\\', '/'))
	.filter((file) => file.endsWith('.ts'));

/** Find the file of an import. The result is undefined for a package. */
function resolveImport(from: string, name: string): string | undefined {
	let path;
	if (name.startsWith('$lib/')) path = name.replace('$lib/', 'lib/');
	else if (name.startsWith('.')) path = join(dirname(from), name);
	else return undefined;
	return [path, `${path}.ts`, `${path}/index.ts`].find((file) => files.includes(file));
}

function readGraph(): ImportGraph {
	return new Map(
		files.map((file) => {
			const { importedFiles } = ts.preProcessFile(readFileSync(`src/${file}`, 'utf-8'));
			const imports = importedFiles.map(({ fileName }) => resolveImport(file, fileName));
			return [file, imports.filter((path) => path !== undefined)];
		})
	);
}

/** Find a chain of imports that ends at its start, or undefined if there is none. */
function findCycle(graph: ImportGraph): string[] | undefined {
	const completed = new Set<string>();
	function visit(file: string, chain: string[]): string[] | undefined {
		if (chain.includes(file)) return [...chain.slice(chain.indexOf(file)), file];
		if (completed.has(file)) return undefined;
		for (const next of graph.get(file) ?? []) {
			const cycle = visit(next, [...chain, file]);
			if (cycle) return cycle;
		}
		completed.add(file);
		return undefined;
	}
	for (const file of graph.keys()) {
		const cycle = visit(file, []);
		if (cycle) return cycle;
	}
	return undefined;
}

describe('module structure', () => {
	const graph = readGraph();

	it('finds a circular import', () => {
		const imports = Object.entries({ a: ['b'], b: ['c', 'd'], c: [], d: ['b'] });
		expect(findCycle(new Map(imports))).toEqual(['b', 'd', 'b']);
	});

	it('reads the imports of the server modules', () => {
		expect(graph.get('lib/server/consent.ts')).toContain('lib/server/db/index.ts');
		expect(graph.get('routes/api/consent/+server.ts')).toContain('lib/server/consent.ts');
	});

	it('has no circular import, also for types', () => {
		expect(findCycle(graph)).toBeUndefined();
	});

	it('has no server module that imports a route', () => {
		const wrong = [...graph].filter(
			([file, imports]) =>
				file.startsWith('lib/') && imports.some((path) => path.startsWith('routes/'))
		);
		expect(wrong).toEqual([]);
	});
});
