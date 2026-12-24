import type { StatusCounters } from '../../execution/index.ts';

import type { HostState, RunState, TaskState } from './run-state.types.ts';

const EmptyCounters: StatusCounters = { 'changed': 0, 'failed': 0, 'ok': 0, 'skipped': 0, 'would-change': 0 };

export const createRunState = (): RunState => ({
	phase: 'idle',
	preflight: [],
	hosts: [],
	activeCommands: [],
	localOutput: [],
	slowestSteps: [],
	slowestCommands: [],
});

export const createTaskState = (id: string): TaskState => ({ id, status: 'pending', steps: [] });

export const createHostState = (name: string, taskIds: readonly string[] = []): HostState => ({
	name,
	connection: 'pending',
	status: 'pending',
	tasks: taskIds.map(createTaskState),
	deferred: [],
	counters: EmptyCounters,
	output: [],
});
