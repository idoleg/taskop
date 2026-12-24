import { RootModuleName } from '../../config/index.ts';
import { resolveHostFilter, toRunIds } from '../../plan/index.ts';

import type { Host, ValidatedConfig, ValidatedFlow, ValidatedGroup, ValidatedModule, ValidatedTask } from '../../config/index.ts';
import type { HostsQuery } from '../../plan/index.ts';
import { HostFilterError } from '../taskop-errors.ts';
import type { FlowInfo, GroupInfo, HostInfo, ModuleInfo, TaskInfo } from '../taskop.types.ts';

export const toHostInfo = ({ name, description, connection }: Host): HostInfo => ({
	name,
	description,
	jumpHost: connection.jumpHost?.name,
});

export const toGroupInfo = ({ name, hostNames }: ValidatedGroup): GroupInfo => ({ name, hostNames: [...hostNames] });

export const toModuleInfo = ({ module, taskIds }: ValidatedModule): ModuleInfo => ({
	name: module.name,
	description: module.description,
	root: module.name === RootModuleName,
	taskIds: [...taskIds],
});

export const toTaskInfo = ({ id, moduleName, task, hostNames, chooseHosts, dependsOn }: ValidatedTask): TaskInfo => ({
	id,
	moduleName,
	name: task.name,
	description: task.description,
	tags: [...task.tags ?? []],
	dangerous: task.dangerous,
	hostNames: hostNames === undefined ? undefined : [...hostNames],
	chooseHosts: chooseHosts ? true : undefined,
	dependsOn: [...dependsOn],
	vars: Object.keys(task.vars ?? {}),
});

export const toFlowInfo = ({ name, description, hostNames, taskIds }: ValidatedFlow): FlowInfo => ({
	name,
	description,
	hostNames: [...hostNames],
	taskIds: [...taskIds],
	runIds: toRunIds(taskIds),
});

// `undefined` — no filter; unknown hosts and groups are an error, not an empty list
const filterHostNames = (config: ValidatedConfig, query: HostsQuery): ReadonlySet<string> | undefined => {
	const { hostNames, errors } = resolveHostFilter(config, query.hosts);

	if (errors.length > 0) {
		throw new HostFilterError(errors);
	}

	return hostNames;
};

export const describeTasks = (config: ValidatedConfig, query: HostsQuery = {}): TaskInfo[] => {
	const hostNames = filterHostNames(config, query);

	return config.tasks
		.filter((task) => hostNames === undefined || task.hostNames === undefined || task.hostNames.some((name) => hostNames.has(name)))
		.map(toTaskInfo);
};

export const describeFlows = (config: ValidatedConfig, query: HostsQuery = {}): FlowInfo[] => {
	const hostNames = filterHostNames(config, query);

	return config.flows.filter((flow) => hostNames === undefined || flow.hostNames.some((name) => hostNames.has(name))).map(toFlowInfo);
};
