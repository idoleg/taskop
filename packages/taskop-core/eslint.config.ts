import { createConfig, type Rules, type Settings } from 'eslint-plugin-boundaries/config';
import { defineConfig } from 'eslint/config';
import type { FlatConfig } from 'typescript-eslint';

import { createBaseConfig } from '../../eslint.base.ts';

type ImportPattern = {
	group: string[];
	message: string;
};

// bottom up: a layer imports only itself and the layers below it, `import type` included
const coreLayers = ['shared', 'services', 'context', 'execution', 'config', 'primitives', 'plan', 'run-model', 'runner', 'facade'];

const boundariesSettings: Settings = {
	'boundaries/root-path': import.meta.dirname,
	// every folder of src is an element: a file of a folder imports another folder only through its index.ts
	'boundaries/elements': [{ type: 'folder', pattern: '*', basePattern: 'src/**' }],
	'boundaries/files': [
		{ category: 'layer', pattern: 'src/*/**', capture: ['layer'] },
		{ category: 'entry', pattern: 'src/*.ts' },
		{ category: 'fake', pattern: 'src/**/*.fake.ts' },
		// imports only the error classes, past index.ts: both sides of the worker boundary rebuild errors from it
		{ category: 'index-exception', pattern: 'src/facade/taskop-errors.ts' },
	],
	// tests set up whatever they check: a test of a primitive runs it in the runner's test context
	'boundaries/ignore': ['src/**/*.test.ts'],
};

// the error classes `facade/taskop-errors.ts` takes past index.ts
const taskopErrorsSources = [
	'src/config/load/config-load-error.ts',
	'src/config/validate/config-validation-error.ts',
	'src/plan/plan-error.ts',
];

const layerPolicies = coreLayers.flatMap((layer, index) => {
	const from = { file: { captured: { layer } } };
	const lowerLayers = coreLayers.slice(0, index + 1).map((lower) => ({ layer: lower }));

	return [
		// another layer only through its own index.ts, not through the index.ts of one of its subfolders
		{ from, allow: { to: { file: { captured: lowerLayers, path: 'src/*/index.ts' } } } },
		// inside a layer, a subfolder through its index.ts
		{
			from,
			allow: { to: { file: { captured: { layer } }, element: { fileInternalPath: 'index.ts' } } },
			dependency: { relationship: { to: ['sibling', 'uncle', 'child'] } },
		},
		// the files in the root of a folder are its contract: its subfolders take them directly
		{ from, allow: { to: { file: { captured: lowerLayers } } }, dependency: { relationship: { to: ['parent', 'ancestor'] } } },
		// fakes are reached by file (no index.ts exports them), and take what they stand in for and other fakes by file too
		{ from: { file: { captured: { layer }, categories: 'fake' } }, allow: { to: { file: { captured: lowerLayers } } } },
		{ from: { file: { captured: { layer }, categories: 'index-exception' } }, allow: { to: { file: { path: taskopErrorsSources } } } },
	];
});

const boundariesRules: Rules = {
	'boundaries/dependencies': ['error', {
		default: 'disallow',
		message: 'Between the folders of the core: only down the layers (shared < services < context < execution < config '
			+ '< primitives < plan < run-model < runner < facade < the entry files), `import type` too, and only through the '
			+ 'index.ts of the folder (docs/overview.md#core-layers).',
		policies: [
			...layerPolicies,
			// the entry files assemble the public API from any file
			{ from: { file: { categories: 'entry' } }, allow: { to: { file: { path: 'src/**' } } } },
		],
	}],
};

const transportFiles = ['src/services/transport/**'];
// fakes stand in for real implementations: only tests and the `taskop-core/testing` entry may reach them
const fakeUsers = ['src/**/*.test.ts', 'src/**/*.fake.ts', 'src/testing.ts'];

const uiLibraryRestriction: ImportPattern = {
	group: ['commander', '@clack/*', 'picocolors', 'ink', 'ink/*', 'ink-*', 'react', 'react/*', 'react-dom', 'react-dom/*'],
	message: 'UI libraries are allowed only in taskop. The core reports through events and Interaction.',
};

const frontendRestriction: ImportPattern = {
	group: ['taskop', 'taskop/*', '**/taskop/src/**', '**/taskop/dist/**'],
	message: 'The core must not depend on the CLI.',
};

const zxRestriction: ImportPattern = {
	group: ['zx', 'zx/*'],
	message: 'zx is used only inside src/services/transport, so it can be replaced without touching the API.',
};

const restrictImports = (...patterns: ImportPattern[]): FlatConfig.RuleEntry => ['error', { patterns }];

const coreIoRules: FlatConfig.Rules = {
	'no-console': ['error'],
	'no-restricted-properties': ['error',
		{ object: 'process', property: 'stdout', message: 'The core does not write to stdout: emit an event instead.' },
		{ object: 'process', property: 'stderr', message: 'The core does not write to stderr: emit an event instead.' },
		{ object: 'process', property: 'stdin', message: 'The core does not read stdin: use the Interaction port.' },
		{ object: 'process', property: 'exit', message: 'Only the CLI sets the exit code.' },
	],
};

export default defineConfig([
	...createBaseConfig(import.meta.dirname),

	createConfig({ files: ['src/**/*.ts'], settings: boundariesSettings, rules: boundariesRules }),

	// core
	{
		files: ['src/**/*.ts'],
		ignores: transportFiles,
		rules: {
			...coreIoRules,
			'no-restricted-imports': restrictImports(uiLibraryRestriction, frontendRestriction, zxRestriction),
		},
	},

	// transport: the only layer allowed to use zx
	{
		files: transportFiles,
		rules: {
			...coreIoRules,
			'no-restricted-imports': restrictImports(uiLibraryRestriction, frontendRestriction),
		},
	},

	// unlike the fakes of the other packages, these ship in `taskop-core/testing`: only real dependencies, and stubs
	// await what they declare async
	{
		files: ['src/**/*.fake.ts'],
		rules: {
			'import-x/no-extraneous-dependencies': ['error', {
				devDependencies: false,
				optionalDependencies: false,
				peerDependencies: true,
				bundledDependencies: false,
			}],
			'@typescript-eslint/require-await': ['error'],
		},
	},

	{
		files: ['src/**/*.ts'],
		ignores: fakeUsers,
		rules: {
			'import-x/no-restricted-paths': ['error', {
				zones: [{
					target: './src',
					from: './src/**/*.fake.ts',
					message: 'Fakes are for tests: export them through src/testing.ts (taskop-core/testing).',
				}],
			}],
		},
	},
]);
