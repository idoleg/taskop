import { defineConfig } from 'eslint/config';

import { createBaseConfig } from './eslint.base.ts';

export default defineConfig([
	...createBaseConfig(import.meta.dirname, { files: ['eslint.base.ts'] }),

	{
		files: ['eslint.base.ts'],
		rules: {
			// the shared config's imports are the root's dev dependencies
			'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
		},
	},
]);
