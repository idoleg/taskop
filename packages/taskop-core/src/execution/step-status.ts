import type { StepStatus } from './step.types.ts';

// From the least to the most significant: a task gets the maximum status of its steps.
const StatusRank: Readonly<Record<StepStatus, number>> = {
	'skipped': 0,
	'ok': 1,
	'would-change': 2,
	'changed': 3,
	'failed': 4,
};

// No steps at all — nothing had to change: `ok`.
export const maxStatus = (statuses: readonly StepStatus[]): StepStatus => (
	statuses.length === 0
		? 'ok'
		: statuses.reduce((max, status) => (StatusRank[status] > StatusRank[max] ? status : max))
);
