import javascript from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import vitest from '@vitest/eslint-plugin';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import importX from 'eslint-plugin-import-x';
import perfectionistPlugin from 'eslint-plugin-perfectionist';
import { type Config, defineConfig } from 'eslint/config';
import globals from 'globals';
import typescript, { type FlatConfig } from 'typescript-eslint';

const sourceFiles = ['src/**/*.ts'];
const testFiles = ['src/**/*.test.ts'];
// helpers only tests import: out of the build like the tests
const testHelperFiles = ['src/**/*.test-utils.ts', 'src/**/*.fake.ts'];
// the package's own configs are linted with its code, their imports are dev dependencies
const configFiles = ['eslint.config.ts', 'vitest.config.ts'];

const stylisticRules: FlatConfig.Rules = {
	// the rule's defaults, not those of `customize`: a multi-line branch of a ternary goes one level deeper than `?`, not two
	'@stylistic/indent': ['error', 'tab'],
	// off for array literals: a multi-line one would have to go one item per line, unpacking argv lists packed in pairs
	// on purpose; their bracket spacing goes unchecked with it
	'@stylistic/list-style': ['error', { overrides: { ArrayExpression: 'off' } }],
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

const typescriptRules: FlatConfig.Rules = {
	'@typescript-eslint/array-type': ['error'],
	'@typescript-eslint/explicit-function-return-type': ['error'],
	'@typescript-eslint/explicit-member-accessibility': ['error', { overrides: { properties: 'no-public' } }],
	'@typescript-eslint/naming-convention': ['error',
		{ selector: 'typeLike', format: ['PascalCase'] },
		{ selector: 'interface', format: ['PascalCase'], custom: { regex: '^I[A-Z]', match: false } },
		// full words: `DefaultValue`, not `DV` or `T`
		{ selector: 'typeParameter', format: ['PascalCase'], custom: { regex: '^[A-Z]{1,2}$', match: false } },
		{ selector: 'variable', format: ['camelCase', 'PascalCase'] },
		{ selector: 'function', format: ['camelCase'] },
		{ selector: 'parameter', format: ['camelCase', 'PascalCase'], leadingUnderscore: 'allow' },
		{ selector: ['classMethod', 'classProperty', 'accessor', 'parameterProperty', 'typeMethod'], format: ['camelCase'] },
	],
	'@typescript-eslint/no-explicit-any': ['error'],
	// an explicit type next to a literal is allowed
	'@typescript-eslint/no-inferrable-types': ['off'],
	'@typescript-eslint/no-non-null-assertion': ['error'],
	'@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
	'@typescript-eslint/prefer-readonly': ['error'],
	'@typescript-eslint/promise-function-async': ['error'],
	'@typescript-eslint/require-await': ['error'],
	'@typescript-eslint/return-await': ['error', 'in-try-catch'],
	// numbers, `any` and objects that are always truthy need an explicit check; strings and nullable values may be tested
	'@typescript-eslint/strict-boolean-expressions': ['error', {
		allowString: true,
		allowNumber: false,
		allowNullableObject: true,
		allowNullableBoolean: true,
		allowNullableString: true,
		allowNullableNumber: false,
		allowNullableEnum: false,
		allowAny: false,
	}],
	'@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: true }],
};

const javascriptRules: FlatConfig.Rules = {
	'eqeqeq': ['error'],
	'id-length': ['error', { min: 2, exceptions: ['_'], properties: 'never' }],
	'logical-assignment-operators': ['error', 'never'],
	// build objects plainly: every field listed, an absent one `undefined`; `cond ? [x] : []` in arrays is fine
	'no-restricted-syntax': ['error',
		{
			selector: 'ObjectExpression > SpreadElement > ConditionalExpression',
			message: 'No conditional spreads in objects: list every field and let an absent one be `undefined` (AGENTS.md).',
		},
		{
			selector: 'ObjectExpression > SpreadElement > LogicalExpression',
			message: 'No conditional spreads in objects: list every field and let an absent one be `undefined` (AGENTS.md).',
		},
	],
	'no-plusplus': ['error'],
	'object-shorthand': ['error'],
};

// parents by depth: a deeper parent is further from the file, so its imports go first
const parentGroups = [5, 4, 3, 2].map((depth) => ({
	groupName: `parent-${depth}x`,
	modifiers: ['value'],
	elementNamePattern: `^${String.raw`\.\./`.repeat(depth)}.+`,
}));

const importRules: FlatConfig.Rules = {
	// a relative import names the `.ts` file, `import type` and runtime `import()` too: `tsc` rewrites it to `.js` in
	// `dist`; NodeNext needs the extension of a JSON import as well
	'import-x/extensions': ['error', 'never', { pattern: { ts: 'always', json: 'always' }, checkTypeImports: true }],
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

const vitestRules: FlatConfig.Rules = {
	'vitest/consistent-test-it': ['error', { fn: 'it' }],
	// type-only tests assert with `expectTypeOf`/`assertType`; `@ts-expect-error` isn't an assertion, so a test of such
	// lines also asserts the case that compiles
	'vitest/expect-expect': ['error', { assertFunctionNames: ['expect', 'expectTypeOf', 'assertType'] }],
	'vitest/no-commented-out-tests': ['error'],
	'vitest/no-conditional-expect': ['error'],
	'vitest/no-disabled-tests': ['error'],
	'vitest/no-focused-tests': ['error'],
	'vitest/no-identical-title': ['error'],
	'vitest/no-standalone-expect': ['error'],
	'vitest/valid-expect': ['error'],
	'vitest/valid-title': ['error'],
	// under `vitest --typecheck` a call like `testRun.createContext()` is collected as a phantom test
	'id-match': ['error', '^(?!test)(?!.*Test$).*$', { properties: false, onlyDeclarations: true }],
};

type BaseConfigOptions = {
	files?: string[];
};

/**
 * The ESLint config every package starts from: TypeScript with type information from the package's `tsconfig.json`
 * (tests included), the code style and the import order. A package adds its own boundaries on top. `files` replaces
 * `src/` for a project laid out otherwise (an example with `taskop.config.ts` in its root).
 */
export const createBaseConfig = (packageDirectory: string, { files = sourceFiles }: BaseConfigOptions = {}): Config[] => defineConfig([
	{
		ignores: ['dist/**'],
	},

	{
		linterOptions: {
			reportUnusedDisableDirectives: 'error',
			reportUnusedInlineConfigs: 'error',
		},
	},

	{
		files: [...files, ...configFiles],
		extends: [
			javascript.configs.recommended,
			typescript.configs.recommendedTypeChecked,
			stylistic.configs.customize({ indent: 'tab', quotes: 'single', semi: true, jsx: false }),
		],
		plugins: {
			'import-x': importX,
			'perfectionist': perfectionistPlugin,
		},
		languageOptions: {
			globals: globals.node,
			parserOptions: {
				projectService: true,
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
		files: [...testFiles, ...testHelperFiles, ...configFiles],
		rules: {
			'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
			// test stubs implement async signatures without awaiting anything
			'@typescript-eslint/require-await': ['off'],
		},
	},

	{
		files: testFiles,
		rules: {
			// asymmetric matchers (`expect.objectContaining()`, `expect.any()`) are typed `any`
			'@typescript-eslint/no-unsafe-argument': ['off'],
			'@typescript-eslint/no-unsafe-assignment': ['off'],
		},
	},

	{
		files: testFiles,
		plugins: { vitest },
		rules: vitestRules,
	},
]);
