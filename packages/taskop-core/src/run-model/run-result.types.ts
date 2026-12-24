import type { StatusCounters, StepStatus } from '../execution/index.ts';
import type { SerializedError } from '../shared/index.ts';

export type { SerializedError } from '../shared/index.ts';

export interface TimedStep {
	readonly hostName: string;
	readonly taskId?: string;
	readonly actionName?: string;
	readonly name: string;
	readonly durationMs: number;
}

export interface TimedCommand {
	readonly hostName?: string;
	readonly taskId?: string;
	readonly command: string;
	readonly durationMs: number;
}

export interface HostResult {
	readonly name: string;
	readonly status: StepStatus;
	// by tasks and deferred actions, not by steps (like PLAY RECAP)
	readonly counters: StatusCounters;
	readonly durationMs: number;
	readonly deferred: {
		readonly requested: readonly string[];
		readonly executed: readonly string[];
	};
	readonly error?: SerializedError;
}

export interface RunResult {
	readonly hosts: readonly HostResult[];
	readonly aborted: boolean;
	// a preflight check failed: no task ran, and the run is a failure even though no host failed
	readonly preflightFailed: boolean;
	readonly durationMs: number;
	readonly slowestSteps: readonly TimedStep[];
}
