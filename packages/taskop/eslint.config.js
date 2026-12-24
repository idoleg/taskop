import boundaries from 'eslint-plugin-boundaries';

import { createBaseConfig } from '../../eslint.base.js';

// `messages` < `format` < `reporters`, `views` (independent of each other) < `cli`, each folder only through its index.ts
const folderImports = {
	messages: [],
	format: ['messages'],
	reporters: ['messages', 'format'],
	views: ['messages', 'format'],
	cli: ['messages', 'format', 'reporters', 'views'],
};

const boundariesSettings = {
	'boundaries/root-path': import.meta.dirname,
	'boundaries/elements': [{ type: 'folder', pattern: 'src/*', partialMatch: false, capture: ['folder'] }],
	// a file in the root of src (a future entry or bin) is above every folder and takes them through their index.ts
	'boundaries/files': [{ category: 'entry', pattern: 'src/*.ts' }],
	// tests set up whatever they check
	'boundaries/ignore': ['src/**/*.test.ts'],
};

const boundariesRules = {
	'boundaries/dependencies': ['error', {
		default: 'disallow',
		message: 'Between the folders of the CLI: messages < format < reporters, views < cli < the files in the root of src, only through the index.ts of the folder (README).',
		policies: [
			...Object.entries(folderImports)
				.filter(([, lowerFolders]) => lowerFolders.length > 0)
				.map(([folder, lowerFolders]) => ({
					from: { element: { captured: { folder } } },
					allow: { to: { element: { captured: lowerFolders.map((lower) => ({ folder: lower })), fileInternalPath: 'index.ts' } } },
				})),
			{ from: { file: { categories: 'entry' } }, allow: { to: { file: { path: 'src/*/index.ts' } } } },
		],
	}],
};

const coreFilesRestrictions = [
	{
		group: ['taskop-core/*', '!taskop-core/client', '!taskop-core/testing'],
		message: 'The CLI uses only the entries of the core: "taskop-core/client".',
	},
	{
		regex: String.raw`^\.\.?/.*taskop-core/`,
		message: 'The CLI uses only the entries of the core: "taskop-core/client".',
	},
];

const coreEntriesMessage = 'The CLI runs in the thread of the consumer: import from "taskop-core/client".';

// a name, not a pattern: patterns follow gitignore, where `taskop-core` would cover `/client` too
const coreEntryPaths = [
	{ name: 'taskop-core', message: coreEntriesMessage },
	{ name: 'taskop-core/testing', message: coreEntriesMessage },
];

const shellEntriesMessage = 'The CLI needs only the quoting and the errors: import from "taskop-shell/quote" or "taskop-shell/errors". '
	+ 'The index would load the catalog and typebox.';

const shellEntryPaths = [{ name: 'taskop-shell', message: shellEntriesMessage }];

const shellFilesRestrictions = [
	{ group: ['taskop-shell/*', '!taskop-shell/quote', '!taskop-shell/errors'], message: shellEntriesMessage },
];

const restrictImports = (paths, patterns) => ['error', { paths, patterns }];

// a dev and optional peer dependency: the published CLI doesn't install it, so only its types may be imported
const operationsTypesOnly = ['error', {
	paths: [{
		name: 'taskop-operations',
		allowTypeImports: true,
		message: 'The CLI takes only the types of the code maps from "taskop-operations": use `import type`.',
	}],
}];

/** @type { import("eslint").Linter.Config[] } */
export default [
	...createBaseConfig(import.meta.dirname),

	{
		files: ['src/**/*.ts'],
		rules: {
			'no-restricted-imports': restrictImports([...coreEntryPaths, ...shellEntryPaths], [...coreFilesRestrictions, ...shellFilesRestrictions]),
			'@typescript-eslint/no-restricted-imports': operationsTypesOnly,
		},
	},

	{
		files: ['src/**/*.ts'],
		plugins: { boundaries },
		settings: boundariesSettings,
		rules: boundariesRules,
	},

	{
		files: ['src/**/*.test.ts'],
		rules: {
			// a test of the CLI sets up a config and fakes as any test of another package does
			'no-restricted-imports': restrictImports([], [...coreFilesRestrictions, ...shellFilesRestrictions]),
		},
	},
];
