import { createBaseConfig } from '../../eslint.base.js';

const internalPackagesRestriction = {
	// a regex, not a group: gitignore-style `taskop-*` would also catch the relative `./taskop-error.ts`
	regex: String.raw`^taskop(-[a-z]+)?(/|$)`,
	message: 'The package depends on nothing of ours: the core depends on it, not the other way around.',
};

const executionRestriction = {
	group: ['zx', 'zx/*', 'node:child_process', 'child_process'],
	message: 'The package describes commands and runs nothing: execution is in the core.',
};

const uiLibraryRestriction = {
	group: ['commander', '@clack/*', 'picocolors', 'ink', 'ink/*', 'ink-*', 'react', 'react/*', 'react-dom', 'react-dom/*'],
	message: 'The package has no UI: it describes commands and parses their output.',
};

/** @type { import("eslint").Linter.Config[] } */
export default [
	...createBaseConfig(import.meta.dirname, { files: ['src/**/*.ts', 'scripts/**/*.ts'] }),

	// a script of the repository, not of the package: it runs shells in Docker and prints a report
	{
		files: ['scripts/**/*.ts'],
		rules: {
			'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
		},
	},

	{
		files: ['src/**/*.ts'],
		rules: {
			'no-console': ['error'],
			'no-restricted-imports': ['error', { patterns: [internalPackagesRestriction, executionRestriction, uiLibraryRestriction] }],
		},
	},

	// test-utils are helpers of tests, excluded from the build like them
	{
		files: ['src/**/*.test.ts', 'src/**/*.test-utils.ts'],
		rules: {
			'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
			// a test runs a command through a real shell: that is how quoting and scripts are checked
			'no-restricted-imports': ['error', { patterns: [internalPackagesRestriction, uiLibraryRestriction] }],
			// test stubs implement async signatures without awaiting anything
			'@typescript-eslint/require-await': ['off'],
		},
	},
];
