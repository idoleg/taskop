import javascript from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { defineConfig } from 'eslint/config';
import importX from 'eslint-plugin-import-x';
import perfectionist from 'eslint-plugin-perfectionist';
import globals from 'globals';
import typescript from 'typescript-eslint';

const sourceFiles = ['src/**/*.ts', 'test/**/*.ts'];
const testFiles = ['src/**/*.test.ts', 'test/**/*.ts'];

const stylisticRules = {
	// the rule's defaults, not those of `customize`: a multi-line branch of a ternary goes one level deeper than `?`, not two
	'@stylistic/indent': ['error', 'tab'],
	// argv and word lists are packed several items to a line on purpose
	'@stylistic/list-style': ['off'],
	// @stylistic 6 moved these into `list-style` (off above), so `customize` no longer turns them on
	'@stylistic/object-curly-spacing': ['error', 'always'],
	'@stylistic/array-bracket-spacing': ['error', 'never'],
	'@stylistic/arrow-parens': ['error', 'always'],
	'@stylistic/brace-style': ['error', '1tbs', { allowSingleLine: true }],
	'@stylistic/curly-newline': ['error', { minElements: 1 }],
	'@stylistic/max-len': ['error', { code: 140 }],
	// `type Name\n\t= | 'a'\n\t| 'b'`: the `=` starts the line, as every other operator
	'@stylistic/operator-linebreak': ['error', 'before', { overrides: { '=': 'before' } }],
	'@stylistic/quotes': ['error', 'single', { avoidEscape: true, allowTemplateLiterals: 'always' }],
	'@stylistic/padding-line-between-statements': [
		'error',
		{ blankLine: 'always', prev: '*', next: ['const', 'let', 'var'] },
		{ blankLine: 'always', prev: ['const', 'let', 'var'], next: '*' },
		{ blankLine: 'any', prev: ['const', 'let', 'var'], next: ['const', 'let', 'var'] },
		{ blankLine: 'always', prev: '*', next: 'block' },
		{ blankLine: 'always', prev: '*', next: 'return' },
	],
	// `//// Title` — a named section of a large file
	'@stylistic/spaced-comment': ['error', 'always', {
		line: { exceptions: ['/', '#'], markers: ['/', '//'] },
		block: { exceptions: ['*'], markers: ['!'], balanced: true },
	}],
};

const typescriptRules = {
	'@typescript-eslint/array-type': ['error'],
	'@typescript-eslint/explicit-function-return-type': ['error'],
	'@typescript-eslint/explicit-member-accessibility': ['error', { overrides: { properties: 'no-public' } }],
	'@typescript-eslint/no-explicit-any': ['error'],
	// an explicit type next to a literal is allowed
	'@typescript-eslint/no-inferrable-types': ['off'],
	'@typescript-eslint/no-non-null-assertion': ['warn'],
	'@typescript-eslint/prefer-readonly': ['error'],
	'@typescript-eslint/promise-function-async': ['error'],
	'@typescript-eslint/require-await': ['error'],
	'@typescript-eslint/return-await': ['error', 'in-try-catch'],
};

const javascriptRules = {
	camelcase: ['warn', { properties: 'always' }],
	eqeqeq: ['error'],
	'no-plusplus': ['warn'],
	'object-shorthand': ['error'],
};

// parents by depth: a deeper parent is further from the file, so its imports go first
const parentGroups = [5, 4, 3, 2].map((depth) => ({
	groupName: `parent-${depth}x`,
	modifiers: ['value'],
	elementNamePattern: `^${String.raw`\.\./`.repeat(depth)}.+`,
}));

const importRules = {
	'import-x/no-cycle': ['error'],
	'import-x/no-extraneous-dependencies': ['error', {
		devDependencies: false,
		optionalDependencies: false,
		peerDependencies: true,
		bundledDependencies: false,
	}],
	'perfectionist/sort-imports': ['error', {
		type: 'natural',
		newlinesBetween: 1,
		customGroups: parentGroups,
		groups: [
			['type-builtin', 'value-builtin'],
			['type-external', 'value-external'],
			'side-effect',
			['type-internal', 'value-internal'],
			'style',
			'unknown',
			...parentGroups.map(({ groupName }) => groupName),
			['type-parent', 'value-parent'],
			['type-sibling', 'value-sibling'],
			['type-index', 'value-index'],
		],
	}],
	'perfectionist/sort-named-imports': ['error', { type: 'natural', ignoreCase: false, ignoreAlias: true }],
	'perfectionist/sort-exports': ['error', { type: 'natural' }],
	'perfectionist/sort-named-exports': ['error', { type: 'natural', ignoreCase: false }],
};

/**
 * The ESLint config every package starts from: TypeScript with type information from the package's `tsconfig.json`
 * (`tsconfig.test.json` for tests), the code style and the import order. A package adds its own boundaries on top.
 */
export const createBaseConfig = (packageDirectory) => defineConfig([
	{
		ignores: ['**/*.js', 'dist/**'],
	},

	{
		files: sourceFiles,
		extends: [
			javascript.configs.recommended,
			typescript.configs.recommended,
			stylistic.configs.customize({ indent: 'tab', quotes: 'single', semi: true, jsx: false }),
		],
		plugins: {
			'import-x': importX,
			perfectionist,
		},
		languageOptions: {
			globals: globals.node,
			parserOptions: {
				project: ['./tsconfig.json'],
				tsconfigRootDir: packageDirectory,
			},
		},
		settings: {
			// without it, `no-cycle` and `no-restricted-paths` don't read the imports of `.ts` files
			'import-x/extensions': ['.ts'],
			'import-x/resolver-next': [createTypeScriptImportResolver({ project: `${packageDirectory}/tsconfig.json` })],
			// eslint-plugin-boundaries resolves imports through the resolvers of eslint-plugin-import
			'import/resolver': { typescript: { project: `${packageDirectory}/tsconfig.json` } },
		},
		rules: {
			...javascriptRules,
			...typescriptRules,
			...stylisticRules,
			...importRules,
		},
	},

	{
		files: testFiles,
		languageOptions: {
			parserOptions: {
				project: ['./tsconfig.test.json'],
			},
		},
		rules: {
			'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
			// test stubs implement async signatures without awaiting anything
			'@typescript-eslint/require-await': ['off'],
		},
	},
]);
