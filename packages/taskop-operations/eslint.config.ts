import { createConfig, type Rules, type Settings } from 'eslint-plugin-boundaries/config';
import { defineConfig } from 'eslint/config';

import { createBaseConfig } from '../../eslint.base.ts';

type ImportPath = {
	name: string;
	importNames: string[];
	message: string;
};

type ImportPattern = {
	group: string[];
	message: string;
};

// No layer order between operations: one takes another only through its index.ts, and `import-x/no-cycle` forbids cycles.
const boundariesSettings: Settings = {
	'boundaries/root-path': import.meta.dirname,
	'boundaries/elements': [{ type: 'operation', pattern: 'src/*', partialMatch: false }],
	'boundaries/files': [{ category: 'entry', pattern: 'src/*.ts' }],
	// a test of an operation sets up the fakes of the operations it calls
	'boundaries/ignore': ['src/**/*.test.ts', 'src/**/*.test-utils.ts'],
};

const boundariesRules: Rules = {
	'boundaries/dependencies': ['error', {
		default: 'disallow',
		message: 'An operation takes another one only through its index.ts.',
		policies: [
			{ from: { element: { type: 'operation' } }, allow: { to: { element: { type: 'operation', fileInternalPath: 'index.ts' } } } },
			{ from: { file: { categories: 'entry' } }, allow: { to: { file: { path: 'src/**' } } } },
		],
	}],
};

const coreInternalsRestriction: ImportPattern = {
	group: ['taskop-core/*', '!taskop-core/testing'],
	message: 'Operations use only the public API: import from "taskop-core".',
};

const testingRestriction: ImportPattern = {
	group: ['taskop-core/testing'],
	message: 'taskop-core/testing is for tests only.',
};

const uiLibraryRestriction: ImportPattern = {
	group: ['commander', '@clack/*', 'picocolors', 'ink', 'ink/*', 'ink-*', 'react', 'react/*', 'react-dom', 'react-dom/*', 'zx', 'zx/*'],
	message: 'Operations report through events (`log`) and ask through `ask`; commands go through `remote`/`local`.',
};

// Operations run the commands of the catalog; a script assembled here would bypass its parsing and its `programs`.
// Exceptions, if any appear, are listed here by file.
const shellBuildingRestriction: ImportPath = {
	name: 'taskop-shell',
	importNames: ['rawShell', 'raw', 'joinCommands'],
	message: 'Operations use the commands of taskop-shell: `invoke`, or `remote`/`local` with `<command>.build`. '
		+ 'A new command goes to its catalog.',
};

export default defineConfig([
	...createBaseConfig(import.meta.dirname),

	{
		files: ['src/**/*.ts'],
		rules: {
			'no-console': ['error'],
			'no-restricted-imports': ['error', {
				paths: [shellBuildingRestriction],
				patterns: [coreInternalsRestriction, testingRestriction, uiLibraryRestriction],
			}],
			'no-restricted-properties': ['error',
				{ object: 'process', property: 'stdout', message: 'Operations do not write to stdout: use `log`.' },
				{ object: 'process', property: 'stderr', message: 'Operations do not write to stderr: use `log`.' },
				{ object: 'process', property: 'stdin', message: 'Operations do not read stdin: use `ask`.' },
				{ object: 'process', property: 'exit', message: 'Only the CLI sets the exit code.' },
			],
		},
	},

	createConfig({ files: ['src/**/*.ts'], settings: boundariesSettings, rules: boundariesRules }),

	// fakes and test-utils are test helpers: excluded from the build like the tests
	{
		files: ['src/**/*.test.ts', 'src/**/*.fake.ts', 'src/**/*.test-utils.ts'],
		rules: {
			'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
			'no-restricted-imports': ['error', { patterns: [coreInternalsRestriction, uiLibraryRestriction] }],
			// test stubs implement async signatures without awaiting anything
			'@typescript-eslint/require-await': ['off'],
		},
	},
]);
