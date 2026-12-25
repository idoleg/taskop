import { defineConfig } from 'eslint/config';

import { createBaseConfig } from './eslint.base.ts';

const RootFiles = ['eslint.base.ts', 'vitest.reporters.ts', 'scripts/**/*.ts', 'docs/assets/demo/*.ts'];

export default defineConfig([
	...createBaseConfig(import.meta.dirname, { files: RootFiles }),

	{
		files: RootFiles,
		rules: {
			// the shared config's and the scripts' imports are the root's dev dependencies
			'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
		},
	},
]);
