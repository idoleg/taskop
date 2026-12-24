import type { FlowInfo, GroupInfo, HostInfo, ModuleInfo, TaskInfo } from 'taskop-core/client';

export interface TaskListOptions {
	readonly tree?: boolean;
	// the hosts with an open connection
	readonly connections?: readonly string[];
}

export interface TaskListData {
	readonly hosts: readonly HostInfo[];
	readonly groups: readonly GroupInfo[];
	readonly modules: readonly ModuleInfo[];
	readonly tasks: readonly TaskInfo[];
	readonly flows: readonly FlowInfo[];
}
