import { findUnregisteredReferences, toHostSelector, toSelectorItems } from '../../select/index.ts';

import type { CoreIssue } from '../../../shared/index.ts';
import type { Module, Task, TaskHosts } from '../../define/index.ts';
import type { HostRegistry } from '../../select/index.ts';
import { findDuplicates, validateName } from '../validate-name.ts';
import { RootModuleName } from '../validate.constants.ts';
import type { TaskEntries } from '../validate.types.ts';

interface TaskHostsOwner {
	readonly ownerKind: 'module' | 'task';
	// the task id or the name of the module
	readonly owner: string;
}

// `[]` allows the task nowhere: it would drop out of every plan with only a warning.
const validateTaskHosts = (hosts: TaskHosts | undefined, owner: TaskHostsOwner, registry: HostRegistry): CoreIssue[] => {
	if (hosts === undefined) {
		return [];
	}

	const selector = toHostSelector(hosts);

	if (toSelectorItems(selector).length === 0) {
		return [{ code: 'core.config.empty-hosts', params: owner }];
	}

	return findUnregisteredReferences(selector, owner, registry);
};

const validateTask = (task: Task, module: Module, registry: HostRegistry): CoreIssue[] => {
	const nameIssues = module.name === RootModuleName
		? validateName(task.name, 'root-task')
		: validateName(task.name, 'task', module.name);

	return [
		...nameIssues,
		...validateTaskHosts(task.hosts, { ownerKind: 'task', owner: `${module.name}:${task.name}` }, registry),
	];
};

const validateModule = (module: Module, registry: HostRegistry): CoreIssue[] => {
	const issues: CoreIssue[] = [];

	// the root module is made by the core: its empty name is what gives its tasks the ids `:name`
	if (module.name !== RootModuleName) {
		issues.push(...validateName(module.name, 'module'));
	}

	issues.push(...validateTaskHosts(module.hosts, { ownerKind: 'module', owner: module.name }, registry));
	issues.push(...module.tasks.flatMap((task) => validateTask(task, module, registry)));

	findDuplicates(module.tasks.map((task) => task.name)).forEach((name) => {
		issues.push({ code: 'core.config.duplicate-task', params: { taskId: `${module.name}:${name}` } });
	});

	return issues;
};

export const validateModules = (modules: readonly Module[], registry: HostRegistry): CoreIssue[] => [
	...findDuplicates(modules.map((module) => module.name))
		.map((name): CoreIssue => ({ code: 'core.config.duplicate-module', params: { module: name } })),
	...modules.flatMap((module) => validateModule(module, registry)),
];

export const validateTaskOwnership = (entriesByTask: TaskEntries): CoreIssue[] =>
	[...entriesByTask.values()]
		.filter((entries) => new Set(entries.map((entry) => entry.module.name)).size > 1)
		.map((entries): CoreIssue => ({ code: 'core.config.task-in-modules', params: { taskIds: entries.map((entry) => entry.id) } }));
