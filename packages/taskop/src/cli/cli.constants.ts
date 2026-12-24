import type { FileConfigLoaderName } from 'taskop-core/client';

/** Exit codes of the `taskop` process. `Usage` covers wrong arguments, a config that can't be loaded and a plan that can't run. */
export const ExitCode = {
	Success: 0,
	Failure: 1,
	Usage: 2,
	Interrupted: 130,
} as const;

export const ReportDurationAfterMs = 1000;

export const FileConfigLoaderNames: readonly FileConfigLoaderName[] = ['node', 'tsx'];
