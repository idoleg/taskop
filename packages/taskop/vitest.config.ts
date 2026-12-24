import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts'],
		typecheck: {
			include: ['src/**/*.test.ts'],
		},
		coverage: {
			provider: 'v8',
			reporter: ['text', 'html'],
			reportsDirectory: './.coverage',
			include: ['src/**/*.ts'],
			exclude: [
				'**/*.d.ts',
				'**/*.test.*',
				'**/*.spec.*',
				'**/dist/**',
				'**/node_modules/**',
			],
		},
	},
});
