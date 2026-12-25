import type { StatusCounters, StepStatus } from '../../execution/index.ts';

import { createHostState, createTaskState } from './create-run-state.ts';
import { findHost, findTask } from './find-run-state.ts';
import type { HostState, OutputLine, RunState, TaskState } from './run-state.types.ts';

export const OutputTailSize = 100;
export const SlowestEntriesLimit = 5;

export const replaceOrAppend = <Item>(items: readonly Item[], current: Item | undefined, next: Item): Item[] => (
	current !== undefined ? items.map((item) => (item === current ? next : item)) : [...items, next]
);

export const updateHost = (state: RunState, hostName: string, update: (host: HostState) => HostState): RunState => {
	const host = findHost(state, hostName);

	return { ...state, hosts: replaceOrAppend(state.hosts, host, update(host ?? createHostState(hostName))) };
};

export const updateTask = (host: HostState, taskId: string, update: (task: TaskState) => TaskState): HostState => {
	const task = findTask(host, taskId);

	return { ...host, tasks: replaceOrAppend(host.tasks, task, update(task ?? createTaskState(taskId))) };
};

export interface TaskLocation {
	readonly hostName: string;
	readonly taskId: string;
}

// `updateOwnHost` changes the host of the task in the same pass: its status or counters
export const updateHostTask = (
	state: RunState,
	{ hostName, taskId }: TaskLocation,
	update: (task: TaskState) => TaskState,
	updateOwnHost: (host: HostState) => HostState = (host) => host,
): RunState =>
	updateHost(state, hostName, (host) => updateTask(updateOwnHost(host), taskId, update));

export const countStatus = (counters: StatusCounters, status: StepStatus): StatusCounters => ({
	...counters,
	[status]: counters[status] + 1,
});

export const insertSlowest = <Entry extends { durationMs: number }>(entries: readonly Entry[], entry: Entry): Entry[] =>
	[...entries, entry]
		.sort((left, right) => right.durationMs - left.durationMs)
		.slice(0, SlowestEntriesLimit);

const appendToTail = (lines: readonly OutputLine[], line: OutputLine): OutputLine[] => [...lines, line].slice(-OutputTailSize);

export const appendOutput = (state: RunState, hostName: string | undefined, line: OutputLine): RunState => (
	hostName === undefined
		? { ...state, localOutput: appendToTail(state.localOutput, line) }
		: updateHost(state, hostName, (host) => ({ ...host, output: appendToTail(host.output, line) }))
);
