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

// The layer order, the index.ts rule and the cycles: the imports resolve to the files on disk, the importing file may not exist.
const lintImports = async (filePath: string, code: string): Promise<string[]> => lintWithRules(filePath, code, importRuleNames);

const layers = ['shared', 'services', 'context', 'execution', 'config', 'primitives', 'plan', 'run-model', 'runner', 'facade'];
const adjacentLayers = layers.slice(1).map((upper, index) => [layers[index], upper]);

// The first case of a kind loads the ESLint config with its plugins and resolver, the fakes build a TypeScript program:
// on a cold CI runner under a parallel `pnpm check` that takes 7–13 s, past vitest's 5 s.
const EslintTestTimeoutMs = 60_000;

describe('layer boundaries', { timeout: EslintTestTimeoutMs }, () => {
	describe.each([
		['core', 'src/runner/start/start-run.ts'],
		['facade', 'src/facade/none/create-local-taskop.ts'],
		['client', 'src/client.ts'],
	])('%s', (_, corePath) => {
		it.each([
			['commander', `import { Command } from 'commander';`],
			['@clack/prompts', `import { confirm } from '@clack/prompts';`],
			['picocolors', `import colors from 'picocolors';`],
			['the CLI', `import { run } from 'taskop';`],
			['a file of the CLI', `import { createConsoleReporter } from '../../../taskop/src/reporters/index.ts';`],
		])('cannot import %s', async (_, code) => {
			expect(await lintBoundaries(corePath, code)).toEqual(['no-restricted-imports']);
		});

		it.each([
			['console', `console.log('done');`],
			['process.stdout', `process.stdout.write('done');`],
			['process.exit', `process.exit(1);`],
		])('cannot use %s', async (_, code) => {
			expect(await lintBoundaries(corePath, code)).toHaveLength(1);
		});
	});

	describe('core', () => {
		it.each([
			['commander', `import { Command } from 'commander';`],
			['@clack/prompts', `import { confirm } from '@clack/prompts';`],
			['picocolors', `import colors from 'picocolors';`],
			['ink', `import { render } from 'ink';`],
			['react', `import React from 'react';`],
			['zx', `import { $ } from 'zx';`],
		])('cannot import %s', async (_, code) => {
			expect(await lintBoundaries('src/runner/start/start-run.ts', code)).toEqual(['no-restricted-imports']);
		});

		it.each([
			['console', `console.log('done');`],
			['process.stdout', `process.stdout.write('done');`],
			['process.stderr', `process.stderr.write('done');`],
			['process.stdin', `process.stdin.read();`],
			['process.exit', `process.exit(1);`],
		])('cannot use %s', async (_, code) => {
			expect(await lintBoundaries('src/runner/start/start-run.ts', code)).toHaveLength(1);
		});

		it('allows zx inside the transport only', async () => {
			expect(await lintBoundaries('src/services/transport/ssh/ssh-transport.ts', `import { $ } from 'zx';`)).toEqual([]);
			expect(await lintBoundaries('src/services/transport/ssh/ssh-transport.ts', `console.log('done');`)).toEqual(['no-console']);
			expect(await lintBoundaries('src/services/events/event-bus.ts', `import { $ } from 'zx';`)).toEqual(['no-restricted-imports']);
		});
	});

	describe('primitives', () => {
		it('can import services and the context registry', async () => {
			const code = [
				`import { MemoStore } from '../../services/index.ts';`,
				`import { getServices } from '../../context/index.ts';`,
			].join('\n');

			expect(await lintBoundaries('src/primitives/remote/remote.ts', code)).toEqual([]);
		});

		it('cannot use zx', async () => {
			expect(await lintBoundaries('src/primitives/remote/remote.ts', `import { $ } from 'zx';`)).toEqual(['no-restricted-imports']);
		});
	});

	describe('layers', () => {
		describe.each(adjacentLayers)('%s < %s', (lower, upper) => {
			it(`${upper} imports ${lower}`, async () => {
				expect(await lintImports(`src/${upper}/sample.ts`, `import { value } from '../${lower}/index.ts';`)).toEqual([]);
			});

			it(`${lower} cannot import ${upper}`, async () => {
				expect(await lintImports(`src/${lower}/sample.ts`, `import { value } from '../${upper}/index.ts';`))
					.toEqual(['boundaries/dependencies']);
			});

			it(`${lower} cannot import a type of ${upper}`, async () => {
				expect(await lintImports(`src/${lower}/sample.ts`, `import type { Value } from '../${upper}/index.ts';`))
					.toEqual(['boundaries/dependencies']);
				expect(await lintImports(`src/${lower}/sample.ts`, `export type { Value } from '../${upper}/index.ts';`))
					.toEqual(['boundaries/dependencies']);
			});
		});

		it('a layer imports the layers below the adjacent one', async () => {
			expect(await lintImports('src/facade/sample.ts', `import { value } from '../shared/index.ts';`)).toEqual([]);
			expect(await lintImports('src/shared/sample.ts', `import { value } from '../facade/index.ts';`))
				.toEqual(['boundaries/dependencies']);
		});

		it('an inline type import counts as an import', async () => {
			expect(await lintImports('src/services/sample.ts', `import { type RunEvent } from '../run-model/index.ts';`))
				.toEqual(['boundaries/dependencies']);
		});

		it('the entry files are above the facade', async () => {
			expect(await lintImports('src/sample.ts', `import { createTaskop } from './facade/index.ts';`)).toEqual([]);
			expect(await lintImports('src/facade/sample.ts', `import { createTaskop } from '../index.ts';`))
				.toEqual(['boundaries/dependencies']);
		});
	});

	describe('index.ts', () => {
		it('another layer is imported through its index.ts', async () => {
			expect(await lintImports('src/runner/sample.ts', `import { createPlan } from '../plan/index.ts';`)).toEqual([]);
			expect(await lintImports('src/runner/sample.ts', `import { createPlan } from '../plan/create-plan.ts';`))
				.toEqual(['boundaries/dependencies']);
			expect(await lintImports('src/runner/sample.ts', `import type { Plan } from '../plan/plan.types.ts';`))
				.toEqual(['boundaries/dependencies']);
		});

		it('a subfolder is imported through its index.ts too', async () => {
			expect(await lintImports('src/runner/hosts/sample.ts', `import { RunSession } from '../session/index.ts';`)).toEqual([]);
			expect(await lintImports('src/runner/hosts/sample.ts', `import { RunSession } from '../session/run-session.ts';`))
				.toEqual(['boundaries/dependencies']);
			expect(await lintImports('src/primitives/sample.ts', `import { remote } from './remote/remote.ts';`))
				.toEqual(['boundaries/dependencies']);
			expect(await lintImports('src/services/transport/ssh/sample.ts', `import { createFakeClock } from '../../clock/clock.ts';`))
				.toEqual(['boundaries/dependencies']);
		});

		it('another layer is imported through its own index.ts, not the index.ts of its subfolder', async () => {
			expect(await lintImports('src/runner/sample.ts', `import { invoke } from '../primitives/invoke/index.ts';`))
				.toEqual(['boundaries/dependencies']);
			expect(await lintImports('src/runner/sample.ts', `import { maskSecret } from '../primitives/secrets/index.ts';`))
				.toEqual(['boundaries/dependencies']);
			expect(await lintImports('src/runner/hosts/sample.ts', `import { invoke } from '../../primitives/invoke/index.ts';`))
				.toEqual(['boundaries/dependencies']);
		});

		it('inside a layer, a sibling, uncle or child subfolder is imported through its index.ts', async () => {
			expect(await lintImports('src/runner/sample.ts', `import { startRun } from './start/index.ts';`)).toEqual([]);
			expect(await lintImports('src/primitives/reboot/sample.ts', `import { ask } from '../ask/index.ts';`)).toEqual([]);
			expect(await lintImports('src/services/transport/ssh/sample.ts', `import { createClock } from '../../clock/index.ts';`))
				.toEqual([]);
		});

		it('the files in the root of a folder are its contract for its subfolders', async () => {
			expect(await lintImports('src/primitives/remote/sample.ts', `import { definePrimitive } from '../define-primitive.ts';`))
				.toEqual([]);
			expect(await lintImports('src/services/transport/ssh/sample.ts', `import { SecretMasker } from '../../secret-masker.ts';`))
				.toEqual([]);
		});

		it('the entry files assemble the public API from any file', async () => {
			expect(await lintImports('src/sample.ts', `import { PlanError } from './plan/plan-error.ts';`)).toEqual([]);
		});

		it('facade/taskop-errors.ts takes the error classes past index.ts, as recorded', async () => {
			const errorImports = [
				`import { ConfigLoadError } from '../config/load/config-load-error.ts';`,
				`import { ConfigValidationError } from '../config/validate/config-validation-error.ts';`,
				`import { PlanError } from '../plan/plan-error.ts';`,
			].join('\n');

			expect(await lintImports('src/facade/taskop-errors.ts', errorImports)).toEqual([]);
			expect(await lintImports('src/facade/create-taskop.ts', `import { PlanError } from '../plan/plan-error.ts';`))
				.toEqual(['boundaries/dependencies']);
		});

		it('facade/taskop-errors.ts takes nothing else past index.ts', async () => {
			expect(await lintImports('src/facade/taskop-errors.ts', `import { startRun } from '../runner/start/start-run.ts';`))
				.toEqual(['boundaries/dependencies']);
			expect(await lintImports('src/facade/taskop-errors.ts', `import { createPlan } from '../plan/create-plan.ts';`))
				.toEqual(['boundaries/dependencies']);
		});
	});

	describe('fakes and tests', () => {
		const contextFakeImport = `import { createTestContext } from '../runner/testing/context.fake.ts';`;
		const clockFakeImport = `import { createFakeClock } from '../../services/clock/clock.fake.ts';`;

		it('a test imports a fake of any layer', async () => {
			expect(await lintImports('src/context/sample.test.ts', contextFakeImport)).toEqual([]);
		});

		it('a fake follows the layer order', async () => {
			expect(await lintImports('src/runner/testing/sample.fake.ts', clockFakeImport)).toEqual([]);
			expect(await lintImports('src/services/sample.fake.ts', contextFakeImport)).toEqual(['boundaries/dependencies']);
		});

		it('production code does not reach a fake of an upper layer', async () => {
			expect(await lintImports('src/services/sample.ts', contextFakeImport)).toEqual(['boundaries/dependencies']);
		});

		it('production code does not reach a fake of a lower layer either', async () => {
			expect(await lintImports('src/runner/sample.ts', `import { createFakeClock } from '../services/clock/clock.fake.ts';`))
				.toEqual(['boundaries/dependencies']);
			expect(await lintImports('src/runner/hosts/sample.ts', clockFakeImport)).toEqual(['boundaries/dependencies']);
		});
	});

	describe('cycles', () => {
		it('a cycle between two folders of one layer fails: no-cycle follows the re-exports of index.ts', async () => {
			expect(await lintImports('src/runner/session/run-session.ts', `import { startRun } from '../start/index.ts';`))
				.toEqual(['import-x/no-cycle']);
		});

		it('a cycle between two layers fails as an import up', async () => {
			const ruleIds = await lintImports('src/context/create-context.ts', `import { startRun } from '../runner/index.ts';`);

			expect(ruleIds.toSorted()).toEqual(['boundaries/dependencies', 'import-x/no-cycle']);
		});
	});

	describe('fakes', () => {
		const fakeImport = `import { createFakeClock } from '../../services/clock/clock.fake.ts';`;

		// the full config: `import-x/no-restricted-paths` resolves the import to the fake on disk
		const lintFakeImport = async (filePath: string): Promise<string[]> => {
			const [result] = await eslint.lintText(fakeImport, { filePath: path.join(packageRoot, filePath) });

			return result.messages
				.map((message) => message.ruleId ?? message.message)
				.filter((ruleId) => ruleId === 'import-x/no-restricted-paths');
		};

		it('the core cannot import a fake', async () => {
			expect(await lintFakeImport('src/runner/start/start-run.ts')).toEqual(['import-x/no-restricted-paths']);
		});

		it.each(['src/runner/start/start-run.test.ts', 'src/runner/testing/context.fake.ts'])('%s can import a fake', async (filePath) => {
			expect(await lintFakeImport(filePath)).toEqual([]);
		});
	});
});
