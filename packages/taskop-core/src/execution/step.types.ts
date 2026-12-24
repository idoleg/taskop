import type { StructuredPatch } from 'diff';

import type { StepStatus } from '../services/index.ts';

// The status is a word of the step events, so it lives with them in the services.
export type { StepStatus } from '../services/index.ts';

export interface StepResult {
	readonly status: StepStatus;
	// only with 'failed': the error was ignored (`ignoreErrors`)
	readonly ignored?: true;
	readonly changed: boolean;
	readonly diff?: StructuredPatch;
}

export type StatusCounters = Readonly<Record<StepStatus, number>>;
