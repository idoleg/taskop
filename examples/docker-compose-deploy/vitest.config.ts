import { defineConfig } from 'vitest/config';

import { vitestReporters } from '../../vitest.reporters.ts';

export default defineConfig({
	test: {
		environment: 'node',
		reporters: vitestReporters('examples/docker-compose-deploy'),
		include: ['src/**/*.test.ts'],
		typecheck: {
			include: ['src/**/*.test.ts'],
		},
	},
});
