import type { Flow, FlowItem, Module } from '../define/index.ts';
import { findUnregisteredItems, resolveHostNames } from '../select/index.ts';
import type { HostRegistry } from '../select/index.ts';

import { findTaskId, moduleTaskIds } from './task-ids.ts';
import type { FlowEntry, TaskEntries } from './validate.types.ts';

interface FlowNormalizationContext {
	readonly registry: HostRegistry;
	// of `defineConfig`, without the root one: a flow lists its tasks by themselves
	readonly modules: readonly Module[];
	readonly entriesByTask: TaskEntries;
}

export const isFlowModule = (item: FlowItem): item is Module => 'tasks' in item;

// An item outside the config expands into nothing: the rules of flows report it.
const expandFlowItem = (item: FlowItem, context: FlowNormalizationContext): string[] => {
	if (isFlowModule(item)) {
		if (!context.modules.includes(item)) {
			return [];
		}

		return moduleTaskIds(item);
	}

	const taskId = findTaskId(item, context.entriesByTask);

	if (taskId === undefined) {
		return [];
	}

	return [taskId];
};

// With an unregistered host or group the flow runs nowhere: the rules report the host, not every task off it.
const resolveFlowHostNames = (flow: Flow, registry: HostRegistry): string[] => {
	if (findUnregisteredItems(flow.hosts, registry).length > 0) {
		return [];
	}

	return resolveHostNames(flow.hosts, registry);
};

export const normalizeFlow = (flow: Flow, context: FlowNormalizationContext): FlowEntry => ({
	flow,
	validated: {
		name: flow.name,
		description: flow.description,
		hostNames: resolveFlowHostNames(flow, context.registry),
		taskIds: flow.tasks.flatMap((item) => expandFlowItem(item, context)),
	},
});
