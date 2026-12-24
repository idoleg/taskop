import type { HostState, RunState, TaskState } from './run-state.types.ts';

export const findHost = (state: RunState, hostName: string): HostState | undefined => (
	state.hosts.find((host) => host.name === hostName)
);

export const findTask = (host: HostState, taskId: string): TaskState | undefined => (
	host.tasks.find((task) => task.id === taskId)
);
