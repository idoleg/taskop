import type { StepResult } from 'taskop-core';

export interface SymlinkOptions {
	readonly path: string;
	// written into the link as it is: relative to the directory of `path`, or absolute
	readonly target: string;
}

export interface SymlinkApi {
	/** A symlink at `path` that points at `target`; `--diff` shows the old target against the new one. */
	points: (options: SymlinkOptions) => Promise<StepResult>;
}
