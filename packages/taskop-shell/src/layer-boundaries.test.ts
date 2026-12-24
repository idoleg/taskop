import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as typescriptParser from '@typescript-eslint/parser';
import { ESLint, Linter } from 'eslint';
import { describe, expect, it } from 'vitest';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const boundaryRuleNames = new Set(['no-console', 'no-restricted-imports']);
const eslint = new ESLint({ cwd: packageRoot });
const linter = new Linter({ configType: 'flat', cwd: packageRoot });

// Only the boundary rules are applied: the full config needs type information for files that don't exist.
const lintBoundaries = async (filePath: string, code: string): Promise<string[]> => {
	const config = await eslint.calculateConfigForFile(path.join(packageRoot, filePath));
	const rules = Object.fromEntries(Object.entries(config?.rules ?? {}).filter(([ruleName]) => boundaryRuleNames.has(ruleName)));

	return linter
		.verify(code, [{ files: ['**/*.ts'], languageOptions: { parser: typescriptParser }, rules }], filePath)
		.map((message) => message.ruleId ?? message.message);
};

describe('the package', () => {
	it('depends only on typebox', () => {
		const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8')) as {
			dependencies?: Record<string, string>;
			peerDependencies?: Record<string, string>;
		};

		expect(Object.keys(manifest.dependencies ?? {})).toEqual(['typebox']);
		expect(manifest.peerDependencies).toBeUndefined();
	});

	it('the entry `/quote` imports nothing: it is what the CLI loads in the main thread', () => {
		expect(readFileSync(path.join(packageRoot, 'src/shell/shell-quote.ts'), 'utf8')).not.toMatch(/^\s*(?:import|export)\s.*\sfrom\s/m);
	});

	it('may import typebox', async () => {
		expect(await lintBoundaries('src/output/parse-json.ts', `import { Value } from 'typebox/value';`)).toEqual([]);
	});

	it.each([
		['the core', `import { remote } from 'taskop-core';`],
		['the entry of the core', `import { createTaskop } from 'taskop-core/client';`],
		['the CLI', `import { runCli } from 'taskop';`],
		['the operations', `import { file } from 'taskop-operations';`],
		['child processes', `import { spawn } from 'node:child_process';`],
		['zx', `import { $ } from 'zx';`],
		['a UI library', `import colors from 'picocolors';`],
	])('cannot import %s', async (_, code) => {
		expect(await lintBoundaries('src/output/parse-json.ts', code)).toEqual(['no-restricted-imports']);
	});

	it('cannot use console', async () => {
		expect(await lintBoundaries('src/output/parse-json.ts', `console.log('done');`)).toEqual(['no-console']);
	});
});
