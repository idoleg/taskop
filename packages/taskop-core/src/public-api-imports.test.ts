import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const sourceRoot = fileURLToPath(new URL('.', import.meta.url));
// static imports and re-exports only: dynamic `import()` is how heavy or optional modules stay out of the graph
const StaticImportPattern = /^\s*(?:import|export)\s(?:[^'";]*?\sfrom\s)?'([^']+)';/gm;
// what stays in the emitted JS: `import type` and `export type` are erased
const ValueImportPattern = /^\s*(?:import|export)\s(?!type\s)(?:[^'";]*?\sfrom\s)?'([^']+)';/gm;
const UiPackages = ['commander', '@clack/', 'picocolors', 'ink', 'react'];

interface ImportGraph {
	readonly files: readonly string[];
	readonly packages: readonly string[];
}

const collectImports = (entry: string, pattern: RegExp = StaticImportPattern): ImportGraph => {
	const files = new Set<string>();
	const packages = new Set<string>();

	const visit = (filePath: string): void => {
		if (files.has(filePath)) {
			return;
		}

		files.add(filePath);

		[...readFileSync(filePath, 'utf8').matchAll(pattern)].forEach(([, specifier]) => {
			if (specifier.startsWith('.')) {
				visit(path.resolve(path.dirname(filePath), specifier.replace(/\.js$/, '.ts')));
			} else if (!specifier.startsWith('node:')) {
				packages.add(specifier);
			}
		});
	};

	visit(path.join(sourceRoot, entry));

	return { files: [...files].map((filePath) => path.relative(sourceRoot, filePath)), packages: [...packages] };
};

describe('the public API', () => {
	const graph = collectImports('index.ts');

	it('the walk reaches the core', () => {
		expect(graph.files).toContain('runner/start/start-run.ts');
		expect(graph.files).toContain('config/load/load-config.ts');
	});

	it('loads no UI library', () => {
		expect(graph.packages.filter((name) => UiPackages.some((ui) => name === ui || name.startsWith(ui)))).toEqual([]);
	});

	it('loads tsx only when a config is loaded', () => {
		expect(graph.packages).not.toContain('tsx/esm/api');
	});
});

describe('the client entry', () => {
	const graph = collectImports('client.ts', ValueImportPattern);

	it('the walk reaches the facade', () => {
		expect(graph.files).toContain('facade/create-taskop.ts');
		expect(graph.files).toContain('run-model/run-state/reduce-run-state.ts');
	});

	const OnlyThroughDynamicImport = ['runner/', 'services/transport/', 'config/load/loaders/', 'config/load/load-config.ts'];

	it.each(OnlyThroughDynamicImport)('statically loads nothing of %s', (part) => {
		expect(graph.files.filter((file) => file.startsWith(part))).toEqual([]);
	});

	it('the implementation of `none` comes with a dynamic import, so the walk does not see it', () => {
		expect(graph.files.filter((file) => file.startsWith('facade/none/'))).toEqual([]);
	});

	// the error classes extend `TaskopError`: the contract of texts, without commands or the shell
	it('statically loads no package but the errors of taskop-shell', () => {
		expect(graph.packages).toEqual(['taskop-shell/errors']);
	});
});
