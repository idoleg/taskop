// no import from vitest: the root has no vitest of its own, each project's vitest.config.ts checks the shape
type VitestReporter = 'default' | ['github-actions', { jobSummary: { title: string } }];

/**
 * Reporters of a workspace project. On GitHub Actions every project writes its own job summary, so the title names
 * the project and the job (`check`, `verify`) instead of vitest's default "Vitest Test Report".
 */
export const vitestReporters = (project: string): VitestReporter[] => {
	if (process.env.GITHUB_ACTIONS !== 'true') {
		return ['default'];
	}

	const job = process.env.GITHUB_JOB ?? 'unknown job';

	return ['default', ['github-actions', { jobSummary: { title: `${project}: tests and types (${job})` } }]];
};
