import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as typescriptParser from '@typescript-eslint/parser';
import { ESLint, Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const boundaryRuleNames = new Set(['no-console', 'no-restricted-imports', 'no-restricted-properties']);
const importRuleNames = new Set(['boundaries/dependencies', 'import-x/no-cycle']);
const eslint = new ESLint({ cwd: packageRoot });
const linter = new Linter({ configType: 'flat', cwd: packageRoot });

const pickRules = (rules: Partial<Linter.RulesRecord>, ruleNames: Set<string>): Partial<Linter.RulesRecord> => Object.fromEntries(
	Object.entries(rules).filter(([ruleName]) => ruleNames.has(ruleName)),
);

const lintWithRules = async (filePath: string, code: string, ruleNames: Set<string>): Promise<string[]> => {
	const absolutePath = path.join(packageRoot, filePath);
	const config = await eslint.calculateConfigForFile(absolutePath);
	const plugins = Object.fromEntries(
		Object.entries(config?.plugins ?? {}).filter(([pluginName]) => ['boundaries', 'import-x'].includes(pluginName)),
	);
	const sampleConfig: Linter.Config = {
		files: ['**/*.ts'],
		languageOptions: { parser: typescriptParser },
		plugins,
		settings: config?.settings,
		rules: pickRules(config?.rules ?? {}, ruleNames),
	};

	return linter
		.verify(code, [sampleConfig], absolutePath)
		.map((message) => message.ruleId ?? message.message);
};

// Only the boundary rules are applied: the full config needs type information for files that don't exist.
const lintBoundaries = async (filePath: string, code: string): Promise<string[]> => lintWithRules(filePath, code, boundaryRuleNames);

// The index.ts rule and the cycles: the imports resolve to the files on disk, the importing file may not exist.
const lintImports = async (filePath: string, code: string): Promise<string[]> => lintWithRules(filePath, code, importRuleNames);

// The first case of a kind loads the ESLint config with its plugins and resolver: on a cold CI runner under a parallel
// `pnpm check` that takes about 6 s, past vitest's 5 s.
const EslintTestTimeoutMs = 60_000;

describe('operations', { timeout: EslintTestTimeoutMs }, () => {
	it('use the public API of the core', async () => {
		expect(await lintBoundaries('src/apt/apt.operation.ts', `import { defineOperation, remote } from 'taskop-core';`))
			.toEqual([]);
	});

	it('run the commands of the shell layer, but assemble no scripts of their own', async () => {
		expect(await lintBoundaries('src/apt/apt.operation.ts', `import { aptGetInstall } from 'taskop-shell';`)).toEqual([]);
		expect(await lintBoundaries('src/apt/apt.operation.ts', `import { rawShell } from 'taskop-shell';`))
			.toEqual(['no-restricted-imports']);
		expect(await lintBoundaries('src/apt/apt.operation.ts', `import { joinCommands, raw } from 'taskop-shell';`))
			.toEqual(['no-restricted-imports', 'no-restricted-imports']);
		expect(await lintBoundaries('src/apt/apt.test.ts', `import { rawShell } from 'taskop-shell';`)).toEqual([]);
	});

	it.each([
		['the core internals', `import { getServices } from 'taskop-core/src/context/context-registry.ts';`],
		['the core build', `import { remote } from 'taskop-core/dist/primitives/exec/remote.js';`],
		['the testing entry', `import { createTestContext } from 'taskop-core/testing';`],
		['zx', `import { $ } from 'zx';`],
		['a UI library', `import colors from 'picocolors';`],
	])('cannot import %s', async (_, code) => {
		expect(await lintBoundaries('src/apt/apt.operation.ts', code)).toEqual(['no-restricted-imports']);
	});

	it.each([
		['console', `console.log('done');`],
		['process.stdout', `process.stdout.write('done');`],
		['process.exit', `process.exit(1);`],
	])('cannot use %s', async (_, code) => {
		expect(await lintBoundaries('src/apt/apt.operation.ts', code)).toHaveLength(1);
	});

	it('tests may import the testing entry, but not the core internals', async () => {
		const internals = `import { getServices } from 'taskop-core/src/context/context-registry.ts';`;

		expect(await lintBoundaries('src/apt/apt.test.ts', `import { createTestContext } from 'taskop-core/testing';`))
			.toEqual([]);
		expect(await lintBoundaries('src/apt/apt.test.ts', internals))
			.toEqual(['no-restricted-imports']);
	});

	describe('between operations', () => {
		it('an operation takes another one through its index.ts', async () => {
			expect(await lintImports('src/apt/sample.ts', `import { file } from '../file/index.ts';`)).toEqual([]);
			expect(await lintImports('src/apt/sample.ts', `import { file } from '../file/file.operation.ts';`))
				.toEqual(['boundaries/dependencies']);
			expect(await lintImports('src/apt/sample.ts', `import type { FileApi } from '../file/file.types.ts';`))
				.toEqual(['boundaries/dependencies']);
			expect(await lintImports('src/apt/update/sample.ts', `import { file } from '../../file/file.operation.ts';`))
				.toEqual(['boundaries/dependencies']);
		});

		it('the files of one operation import each other directly', async () => {
			expect(await lintImports('src/apt/repository/sample.ts', `import { aptUpdate } from '../update/update.method.ts';`))
				.toEqual([]);
		});

		it('the entry imports any file', async () => {
			expect(await lintImports('src/sample.ts', `import { file } from './file/file.operation.ts';`)).toEqual([]);
		});

		it('a test sets up the fakes of the operations it calls', async () => {
			const fakeImport = `import { createFileState } from '../file/file-state.fake.ts';`;

			expect(await lintImports('src/apt/sample.test.ts', fakeImport)).toEqual([]);
			expect(await lintImports('src/apt/sample.ts', fakeImport)).toEqual(['boundaries/dependencies']);
		});

		// apt/repository takes `file/index.ts`, which re-exports `file.operation.ts`
		it.each([
			['an import', `import { apt } from '../apt/index.ts';`],
			['a re-export', `export * from '../apt/index.ts';`],
		])('a cycle between two operations through %s of index.ts fails', async (_, code) => {
			expect(await lintImports('src/file/file.operation.ts', code)).toEqual(['import-x/no-cycle']);
		});
	});
});
