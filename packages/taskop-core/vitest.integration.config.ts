import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'node',
		include: ['test/integration/**/*.integration.test.ts'],
		passWithNoTests: true,
		testTimeout: 120_000,
		hookTimeout: 300_000,
	},
});
