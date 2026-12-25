import type { Reporter } from '../define-reporter.ts';

/** Options of `createLogFileReporter`: the directory is created when the reporter attaches, a failure there throws. */
export interface LogFileReporterOptions {
	readonly directory: string;
	// how many newest files to keep, 50 by default
	readonly maxFiles?: number;
	// when a run gets its file, for its name
	readonly now?: () => Date;
}

export interface LogFileReporterApi {
	// `undefined` — the run hasn't said yet what it was started with, or the log isn't written
	filePathOf: (runId: string) => string | undefined;
}

export type LogFileReporter = LogFileReporterApi & Reporter;
