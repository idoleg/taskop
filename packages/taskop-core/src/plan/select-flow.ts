import { LocalHostName } from '../config/index.ts';
import type { ValidatedConfig, ValidatedFlow } from '../config/index.ts';
import type { CoreIssue, CoreText } from '../shared/index.ts';

import { FlowPrefix } from './flow-prefix.ts';
import { resolveHostFilter } from './host-filter.ts';
import type { PlanEntry, SelectedEntries } from './plan-entry.ts';
import type { Selection } from './plan.types.ts';
import { ConfirmSuffix, filterByTags } from './select-tasks.ts';

export const isFlowSelector = (selector: string): boolean => selector.startsWith(FlowPrefix);

// `edge:health`, then `edge:health#2`, … — names never contain `#`, so a repeat can't clash with another task
export const RepeatSeparator = '#';

export const toRunIds = (taskIds: readonly string[]): string[] =>
	taskIds.map((taskId, index) => {
		const before = taskIds.slice(0, index).filter((id) => id === taskId).length;

		return before === 0 ? taskId : `${taskId}${RepeatSeparator}${before + 1}`;
	});

const parseFlowSelector = (selector: string): { name: string; confirms: boolean } => {
	const confirms = selector.endsWith(ConfirmSuffix);

	return { name: selector.slice(FlowPrefix.length, confirms ? -ConfirmSuffix.length : undefined), confirms };
};

const failed = (errors: readonly CoreIssue[]): SelectedEntries => ({ entries: [], confirmedIds: new Set(), warnings: [], errors });

const findFlow = (config: ValidatedConfig, name: string): CoreIssue | ValidatedFlow => {
	const flow = config.flows.find((item) => item.name === name);

	if (flow) {
		return flow;
	}

	const flows = config.flows.map((item) => `${FlowPrefix}${item.name}`);

	return { code: 'core.plan.unknown-flow', params: { flow: `${FlowPrefix}${name}`, flows } };
};

// The flow decides the order, and the config check made sure every dependency comes earlier: no topological sort,
// no `--with-deps`. `--hosts` narrows the hosts of the flow, `--tags`/`--skip-tags` drop single runs.
export const selectFlow = (config: ValidatedConfig, selection: Selection): SelectedEntries => {
	const [selector, ...others] = selection.selectors;

	if (others.length > 0 || !isFlowSelector(selector)) {
		return failed([{ code: 'core.plan.flow-not-alone', params: { selectors: selection.selectors } }]);
	}

	const { name, confirms } = parseFlowSelector(selector);
	const flow = findFlow(config, name);

	if ('code' in flow) {
		return failed([flow]);
	}

	const hostFilter = resolveHostFilter(config, selection.hosts);
	const hostNames = flow.hostNames.filter((hostName) => hostFilter.hostNames?.has(hostName) ?? true);
	const tasksById = new Map(config.tasks.map((task) => [task.id, task]));
	const runIds = toRunIds(flow.taskIds);
	// a task runs only on its own hosts among those of the flow; on none of the selected ones — not at all
	const entries = flow.taskIds
		.flatMap((taskId, index): PlanEntry[] => {
			const task = tasksById.get(taskId);
			// a task without hosts runs on any host of the flow but `local`: it goes there only where it's named
			const taskHostNames = hostNames.filter((hostName) => task?.hostNames?.includes(hostName) ?? hostName !== LocalHostName);

			return task && taskHostNames.length > 0 ? [{ id: runIds[index], task, hostNames: taskHostNames }] : [];
		})
		.filter((entry) => filterByTags([entry.task], selection.tags, selection.skipTags).length > 0);
	const dangerousIds = entries.filter((entry) => entry.task.task.dangerous !== undefined).map((entry) => entry.id);
	const selected = hostFilter.hostNames;
	const outsideHosts: CoreIssue[] = selected !== undefined && hostNames.length === 0
		? [{ code: 'core.plan.flow-outside-hosts', params: { flow: selector, hostNames: flow.hostNames, selected: [...selected] } }]
		: [];

	const nothingToConfirm = confirms && dangerousIds.length === 0;
	const warnings: CoreText[] = nothingToConfirm ? [{ code: 'core.plan.nothing-to-confirm', params: { selector, flow: true } }] : [];

	return {
		entries,
		confirmedIds: new Set(confirms ? dangerousIds : []),
		warnings,
		errors: [...hostFilter.errors, ...outsideHosts],
		hostChoice: undefined,
		flow: { name: flow.name, description: flow.description },
	};
};
