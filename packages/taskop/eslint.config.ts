import { createConfig, type Rules, type Settings } from 'eslint-plugin-boundaries/config';
import { defineConfig } from 'eslint/config';
import type { FlatConfig } from 'typescript-eslint';

import { createBaseConfig } from '../../eslint.base.ts';

type ImportPath = {
	name: string;
	message: string;
};

type ImportPattern = {
	group?: string[];
	regex?: string;
	message: string;
};

// `messages` < `format` < `reporters`, `views` (independent of each other) < `cli`, each folder only through its index.ts
const folderImports: Record<string, string[]> = {
	messages: [],
	format: ['messages'],
	reporters: ['messages', 'format'],
	views: ['messages', 'format'],
	cli: ['messages', 'format', 'reporters', 'views'],
};

const boundariesSettings: Settings = {
	'boundaries/root-path': import.meta.dirname,
	'boundaries/elements': [{ type: 'folder', pattern: 'src/*', partialMatch: false, capture: ['folder'] }],
	// a file in the root of src (a future entry or bin) is above every folder and takes them through their index.ts
	'boundaries/files': [{ category: 'entry', pattern: 'src/*.ts' }],
	// tests set up whatever they check
	'boundaries/ignore': ['src/**/*.test.ts'],
};

const boundariesRules: Rules = {
	'boundaries/dependencies': ['error', {
		default: 'disallow',
		message: 'Between the folders of the CLI: messages < format < reporters, views < cli < the files in the root of src, '
			+ 'only through the index.ts of the folder (README).',
		policies: [
			...Object.entries(folderImports)
				.filter(([, lowerFolders]) => lowerFolders.length > 0)
				.map(([folder, lowerFolders]) => {
					const captured = lowerFolders.map((lower) => ({ folder: lower }));

					return {
						from: { element: { captured: { folder } } },
						allow: { to: { element: { captured, fileInternalPath: 'index.ts' } } },
					};
				}),
			{ from: { file: { categories: 'entry' } }, allow: { to: { file: { path: 'src/*/index.ts' } } } },
		],
	}],
};

const coreFilesRestrictions: ImportPattern[] = [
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
const coreEntryPaths: ImportPath[] = [
	{ name: 'taskop-core', message: coreEntriesMessage },
	{ name: 'taskop-core/testing', message: coreEntriesMessage },
];

const shellEntriesMessage = 'The CLI needs only the quoting and the errors: import from "taskop-shell/quote" or "taskop-shell/errors". '
	+ 'The index would load the catalog and typebox.';

const shellEntryPaths: ImportPath[] = [{ name: 'taskop-shell', message: shellEntriesMessage }];

const shellFilesRestrictions: ImportPattern[] = [
	{ group: ['taskop-shell/*', '!taskop-shell/quote', '!taskop-shell/errors'], message: shellEntriesMessage },
];

const restrictImports = (paths: ImportPath[], patterns: ImportPattern[]): FlatConfig.RuleEntry => ['error', { paths, patterns }];

// a dev and optional peer dependency: the published CLI doesn't install it, so only its types may be imported
const operationsTypesOnly: FlatConfig.RuleEntry = ['error', {
	paths: [{
		name: 'taskop-operations',
		allowTypeImports: true,
		message: 'The CLI takes only the types of the code maps from "taskop-operations": use `import type`.',
	}],
}];

export default defineConfig([
	...createBaseConfig(import.meta.dirname),

	{
		files: ['src/**/*.ts'],
		rules: {
			'no-restricted-imports': restrictImports(
				[...coreEntryPaths, ...shellEntryPaths],
				[...coreFilesRestrictions, ...shellFilesRestrictions],
			),
			'@typescript-eslint/no-restricted-imports': operationsTypesOnly,
		},
	},

	createConfig({ files: ['src/**/*.ts'], settings: boundariesSettings, rules: boundariesRules }),

	{
		files: ['src/**/*.test.ts'],
		rules: {
			// a test of the CLI sets up a config and fakes as any test of another package does
			'no-restricted-imports': restrictImports([], [...coreFilesRestrictions, ...shellFilesRestrictions]),
		},
	},
]);
