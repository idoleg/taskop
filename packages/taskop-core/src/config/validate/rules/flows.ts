import { findUnregisteredReferences, toSelectorItems } from '../../select/index.ts';

import type { CoreIssue } from '../../../shared/index.ts';
import type { ValidatedTask } from '../../config.types.ts';
import type { Flow, Module } from '../../define/index.ts';
import type { HostRegistry } from '../../select/index.ts';
import { isFlowModule } from '../normalize-flows.ts';
import { findDuplicates, validateName } from '../validate-name.ts';
import type { FlowEntry, TaskEntries } from '../validate.types.ts';

interface FlowRulesContext {
	readonly registry: HostRegistry;
	// of `defineConfig`, without the root one: a flow lists its tasks by themselves
	readonly modules: readonly Module[];
	readonly entriesByTask: TaskEntries;
	readonly tasks: readonly ValidatedTask[];
}

type TasksById = ReadonlyMap<string, ValidatedTask>;

// Items outside the config are reported, not silently dropped: a flow that skips a step is worse than an error.
const validateFlowItems = (flow: Flow, context: FlowRulesContext): CoreIssue[] => {
	const issues: CoreIssue[] = [];

	flow.tasks.forEach((item) => {
		if (isFlowModule(item)) {
			if (!context.modules.includes(item)) {
				issues.push({ code: 'core.config.flow-unknown-module', params: { module: item.name, flow: flow.name } });
			}
		} else if (!context.entriesByTask.has(item)) {
			issues.push({ code: 'core.config.flow-unknown-task', params: { task: item.name, flow: flow.name } });
		}
	});

	return issues;
};

// A task without hosts of its own runs on every host of the flow, any other — only on its own hosts among them
// (`base:ufw` of web1 in a flow of web1 and web2). One that fits none of them is a mistake in the flow.
const validateTaskHosts = (flow: Flow, hostNames: readonly string[], task: ValidatedTask): CoreIssue[] => {
	const taskHostNames = task.hostNames;

	if (taskHostNames === undefined || hostNames.length === 0) {
		return [];
	}

	if (hostNames.some((hostName) => taskHostNames.includes(hostName))) {
		return [];
	}

	return [{ code: 'core.config.flow-task-hosts', params: { flow: flow.name, taskId: task.id, taskHostNames, hostNames } }];
};

// The flow sets the order itself, so every dependency must already have run by then.
const validateOrder = (flow: Flow, taskIds: readonly string[], tasksById: TasksById): CoreIssue[] => {
	const issues: CoreIssue[] = [];

	taskIds.forEach((taskId, index) => {
		const before = new Set(taskIds.slice(0, index));
		const missing = (tasksById.get(taskId)?.dependsOn ?? []).filter((dependencyId) => !before.has(dependencyId));

		if (missing.length > 0) {
			issues.push({ code: 'core.config.flow-order', params: { flow: flow.name, taskId, missing } });
		}
	});

	return issues;
};

const validateFlow = (entry: FlowEntry, context: FlowRulesContext, tasksById: TasksById): CoreIssue[] => {
	const issues: CoreIssue[] = [];
	const { flow, validated } = entry;
	const uniqueTasks = [...new Set(validated.taskIds)]
		.map((taskId) => tasksById.get(taskId))
		.filter((task) => task !== undefined);

	issues.push(...validateName(flow.name, 'flow'));
	issues.push(...findUnregisteredReferences(flow.hosts, { ownerKind: 'flow', owner: flow.name }, context.registry));

	if (toSelectorItems(flow.hosts).length === 0) {
		issues.push({ code: 'core.config.empty-hosts', params: { ownerKind: 'flow', owner: flow.name } });
	}

	issues.push(...validateFlowItems(flow, context));

	if (flow.tasks.length === 0) {
		issues.push({ code: 'core.config.empty-flow', params: { flow: flow.name } });
	}

	issues.push(...uniqueTasks.flatMap((task) => validateTaskHosts(flow, validated.hostNames, task)));
	issues.push(...validateOrder(flow, validated.taskIds, tasksById));

	return issues;
};

export const validateFlows = (flows: readonly FlowEntry[], context: FlowRulesContext): CoreIssue[] => {
	const tasksById = new Map(context.tasks.map((task) => [task.id, task]));

	return [
		...findDuplicates(flows.map((entry) => entry.flow.name))
			.map((name): CoreIssue => ({ code: 'core.config.duplicate-flow', params: { flow: name } })),
		...flows.flatMap((entry) => validateFlow(entry, context, tasksById)),
	];
};
