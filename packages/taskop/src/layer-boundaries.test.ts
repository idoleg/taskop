import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as typescriptParser from '@typescript-eslint/parser';
import { ESLint, Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const eslint = new ESLint({ cwd: packageRoot });
const linter = new Linter({ configType: 'flat', cwd: packageRoot });

// Only the boundary rule is applied: the full config needs type information for files that don't exist.
const lintBoundaries = async (filePath: string, specifier: string): Promise<string[]> => {
	const config = await eslint.calculateConfigForFile(path.join(packageRoot, filePath));
	const rules = { 'no-restricted-imports': config?.rules?.['no-restricted-imports'] };
	const code = `import { something } from '${specifier}';`;

	return linter
		.verify(code, [{ files: ['**/*.ts'], languageOptions: { parser: typescriptParser }, rules }], filePath)
		.map((message) => message.ruleId ?? message.message);
};

// Only the rule of type-only packages, with the plugin that defines it.
const lintTypeOnly = async (filePath: string, code: string): Promise<string[]> => {
	const config = await eslint.calculateConfigForFile(path.join(packageRoot, filePath));
	const sampleConfig: Linter.Config = {
		files: ['**/*.ts'],
		languageOptions: { parser: typescriptParser },
		plugins: { '@typescript-eslint': config?.plugins?.['@typescript-eslint'] ?? {} },
		rules: { '@typescript-eslint/no-restricted-imports': config?.rules?.['@typescript-eslint/no-restricted-imports'] },
	};

	return linter
		.verify(code, [sampleConfig], filePath)
		.map((message) => message.ruleId ?? message.message);
};

// The folder order and the index.ts rule: the imports resolve to the files on disk, the importing file may not exist.
const lintFolderImport = async (filePath: string, code: string): Promise<string[]> => {
	const absolutePath = path.join(packageRoot, filePath);
	const config = await eslint.calculateConfigForFile(absolutePath);
	const sampleConfig: Linter.Config = {
		files: ['**/*.ts'],
		languageOptions: { parser: typescriptParser },
		plugins: { boundaries: config?.plugins?.boundaries ?? {} },
		settings: config?.settings,
		rules: { 'boundaries/dependencies': config?.rules?.['boundaries/dependencies'] },
	};

	return linter
		.verify(code, [sampleConfig], absolutePath)
		.map((message) => message.ruleId ?? message.message);
};

// The first case of a kind loads the ESLint config with its plugins and resolver: on a cold CI runner under a parallel
// `pnpm check` that takes about 5 s, vitest's default.
const EslintTestTimeoutMs = 60_000;

describe('folders', { timeout: EslintTestTimeoutMs }, () => {
	it.each([
		['reporters', 'format', `import { truncate } from '../format/index.ts';`],
		['views', 'format', `import { formatLeader } from '../format/index.ts';`],
		['cli', 'format', `import { formatDuration } from '../format/index.ts';`],
		['cli', 'reporters', `import { createConsoleReporter } from '../reporters/index.ts';`],
		['cli', 'views', `import { SymbolsLegend } from '../views/index.ts';`],
		['format', 'messages', `import { renderText } from '../messages/index.ts';`],
		['reporters', 'messages', `import { renderError } from '../messages/index.ts';`],
		['views', 'messages', `import { renderText } from '../messages/index.ts';`],
		['cli', 'messages', `import { renderError } from '../messages/index.ts';`],
	])('%s imports %s', async (folder, _, code) => {
		expect(await lintFolderImport(`src/${folder}/sample.ts`, code)).toEqual([]);
	});

	it.each([
		['format', 'reporters', `import { createConsoleReporter } from '../reporters/index.ts';`],
		['format', 'views', `import type { ViewOptions } from '../views/index.ts';`],
		['reporters', 'views', `import { SymbolsLegend } from '../views/index.ts';`],
		['views', 'reporters', `import type { ConsoleReporterOptions } from '../reporters/index.ts';`],
		['reporters', 'cli', `import { runCli } from '../cli/index.ts';`],
		['views', 'cli', `import type { CliEnvironment } from '../cli/index.ts';`],
		['messages', 'format', `import { truncate } from '../format/index.ts';`],
	])('%s cannot import %s', async (folder, _, code) => {
		expect(await lintFolderImport(`src/${folder}/sample.ts`, code)).toEqual(['boundaries/dependencies']);
	});

	it('another folder is imported through its index.ts', async () => {
		expect(await lintFolderImport('src/views/facts/sample.ts', `import { formatTable } from '../../format/format-table.ts';`))
			.toEqual(['boundaries/dependencies']);
		expect(await lintFolderImport('src/cli/sample.ts', `import type { ConsoleTheme } from '../format/console-theme.types.ts';`))
			.toEqual(['boundaries/dependencies']);
	});

	it('a file in the root of src takes the folders through their index.ts', async () => {
		expect(await lintFolderImport('src/bin.ts', `import { runCli } from './cli/index.ts';`)).toEqual([]);
		expect(await lintFolderImport('src/bin.ts', `import { runCli } from './cli/run-cli.ts';`)).toEqual(['boundaries/dependencies']);
		expect(await lintFolderImport('src/bin.ts', `import type { ConsoleTheme } from './format/console-theme.types.ts';`))
			.toEqual(['boundaries/dependencies']);
	});

	it('a test imports any file', async () => {
		expect(await lintFolderImport('src/views/sample.test.ts', `import { createConsoleTheme } from '../format/console-theme.ts';`))
			.toEqual([]);
	});
});

// The other wrong imports don't resolve: the entries of the core are physically importable, only this rule stops them.
describe('layer boundaries', { timeout: EslintTestTimeoutMs }, () => {
	it('production code reaches the core only through the client', async () => {
		expect(await lintBoundaries('src/cli/parse-cli.ts', 'taskop-core/client')).toEqual([]);
		expect(await lintBoundaries('src/cli/parse-cli.ts', 'taskop-core')).toEqual(['no-restricted-imports']);
		expect(await lintBoundaries('src/cli/parse-cli.ts', 'taskop-core/testing')).toEqual(['no-restricted-imports']);
	});

	it('takes only the quoting and the errors from the shell layer', async () => {
		expect(await lintBoundaries('src/cli/parse-cli.ts', 'taskop-shell/quote')).toEqual([]);
		expect(await lintBoundaries('src/messages/render-text.ts', 'taskop-shell/errors')).toEqual([]);
		expect(await lintBoundaries('src/cli/parse-cli.ts', 'taskop-shell')).toEqual(['no-restricted-imports']);
	});

	it('takes only the types of the operations: the published CLI doesn\'t install them', async () => {
		expect(await lintTypeOnly('src/messages/operations.messages.ts', `import type { OperationsCodes } from 'taskop-operations';`))
			.toEqual([]);
		expect(await lintTypeOnly('src/messages/operations.messages.ts', `import { OperationError } from 'taskop-operations';`))
			.toEqual(['@typescript-eslint/no-restricted-imports']);
	});

	it('a test imports what a test of another package would', async () => {
		expect(await lintBoundaries('src/cli/run-cli.test.ts', 'taskop-core')).toEqual([]);
		expect(await lintBoundaries('src/cli/run-cli.test.ts', 'taskop-core/testing')).toEqual([]);
		expect(await lintBoundaries('src/cli/run-cli.test.ts', 'taskop-shell')).toEqual([]);
	});
});
