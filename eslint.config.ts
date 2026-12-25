import { defineConfig } from 'eslint/config';

import { createBaseConfig } from './eslint.base.ts';

export default defineConfig([
	...createBaseConfig(import.meta.dirname, { files: ['eslint.base.ts', 'vitest.reporters.ts', 'scripts/**/*.ts'] }),

	{
		files: ['eslint.base.ts', 'vitest.reporters.ts', 'scripts/**/*.ts'],
		rules: {
			// the shared config's and the scripts' imports are the root's dev dependencies
			'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
		},
	},
]);
