import { LocalHostName } from '../config/index.ts';
import type { ValidatedConfig, ValidatedTask } from '../config/index.ts';
import type { RunMode } from '../context/index.ts';
import type { CoreIssue, CoreText } from '../shared/index.ts';

import { resolveHostFilter } from './host-filter.ts';
import { orderRuns } from './order-tasks.ts';
import type { OrderedRuns, SelectedRun } from './order-tasks.ts';
import type { PlanEntry, SelectedEntries } from './plan-entry.ts';
import { planVars } from './plan-vars.ts';
import type { HostChoice, Plan, PlannedHost, PlannedPreflightCheck, PlannedTask, Selection } from './plan.types.ts';
import { isFlowSelector, selectFlow, toRunIds } from './select-flow.ts';
import { filterByTags, selectTasks } from './select-tasks.ts';
import type { SelectorMatch } from './select-tasks.ts';

// `unbound` — no hosts of its own and no `--hosts`; `choice` — `chooseFrom(…)` without `--hosts`;
// `excluded` — `--hosts` doesn't intersect the hosts of the task
type HostAssignment
	= { readonly kind: 'hosted'; readonly hostNames: readonly string[] }
		| { readonly kind: 'unbound' }
		| { readonly kind: 'choice' }
		| { readonly kind: 'excluded'; readonly warning: CoreText }
		| { readonly kind: 'notLocal' };

interface AssignedTask {
	readonly task: ValidatedTask;
	readonly assignment: HostAssignment;
}

const toPlannedTask = ({ id, task: { id: taskId, moduleName, task } }: PlanEntry, confirmedIds: ReadonlySet<string>): PlannedTask => {
	const confirmed = task.dangerous !== undefined && confirmedIds.has(id) ? true : undefined;

	return {
		id,
		taskId,
		moduleName,
		name: task.name,
		description: task.description,
		tags: [...(task.tags ?? [])],
		dangerous: task.dangerous,
		confirmed,
	};
};

// `!` confirms only dangerous tasks; on a selector without them it changes nothing, which is worth a warning
const findUselessConfirmations = (matches: readonly SelectorMatch[], tasksById: ReadonlyMap<string, ValidatedTask>): CoreText[] =>
	matches
		.filter((match) => match.confirms && match.taskIds.length > 0)
		.filter((match) => match.taskIds.every((taskId) => tasksById.get(taskId)?.task.dangerous === undefined))
		.map((match): CoreText => ({ code: 'core.plan.nothing-to-confirm', params: { selector: match.selector, flow: false } }));

// Every match of every selector in the order of the selectors; a task matched twice runs twice.
const toSelectedRuns = (matches: readonly SelectorMatch[], tasksById: ReadonlyMap<string, ValidatedTask>): SelectedRun[] =>
	matches.flatMap((match) => match.taskIds.flatMap((taskId): SelectedRun[] => {
		const task = tasksById.get(taskId);

		return task ? [{ task, confirmed: match.confirms && task.task.dangerous !== undefined }] : [];
	}));

const distinctTasks = (runs: readonly SelectedRun[]): ValidatedTask[] => [...new Set(runs.map((run) => run.task))];

const findMissingDependencies = (tasks: readonly ValidatedTask[], chosen: ReadonlySet<string>): CoreText[] =>
	tasks.flatMap((task): CoreText[] => {
		const missing = task.dependsOn.filter((dependencyId) => !chosen.has(dependencyId));

		return missing.length > 0 ? [{ code: 'core.plan.missing-dependencies', params: { taskId: task.id, missing } }] : [];
	});

const assignHosts = (task: ValidatedTask, config: ValidatedConfig, filterHostNames: ReadonlySet<string> | undefined): HostAssignment => {
	// an error, not the warning of `excluded`: `--hosts local` asks to run here what can't run here
	if (filterHostNames?.has(LocalHostName) && !task.hostNames?.includes(LocalHostName)) {
		return { kind: 'notLocal' };
	}

	if (task.hostNames === undefined) {
		return filterHostNames === undefined
			? { kind: 'unbound' }
			: { kind: 'hosted', hostNames: config.hosts.map((host) => host.name).filter((hostName) => filterHostNames.has(hostName)) };
	}

	if (filterHostNames === undefined && task.chooseHosts) {
		return { kind: 'choice' };
	}

	const hostNames = filterHostNames === undefined
		? task.hostNames
		: task.hostNames.filter((hostName) => filterHostNames.has(hostName));

	if (hostNames.length === 0) {
		const selected = [...filterHostNames ?? []];

		return {
			kind: 'excluded',
			warning: { code: 'core.plan.excluded-task', params: { taskId: task.id, hostNames: task.hostNames, selected } },
		};
	}

	return { kind: 'hosted', hostNames };
};

const tasksAssigned = (assigned: readonly AssignedTask[], kind: HostAssignment['kind']): ValidatedTask[] =>
	assigned
		.filter(({ assignment }) => assignment.kind === kind)
		.map(({ task }) => task);

// A check of the config — on every host of the plan; of modules — on the hosts of their tasks in the plan, and `run`
// only when the plan has any of them.
const planPreflight = (
	config: ValidatedConfig,
	entries: readonly PlanEntry[],
	planHostNames: readonly string[],
): PlannedPreflightCheck[] => (
	config.preflight.flatMap(({ check, hostNames, moduleNames }) => {
		const moduleEntries = moduleNames === undefined ? entries : entries.filter((entry) => moduleNames.includes(entry.task.moduleName));
		const scopeHostNames = moduleNames === undefined
			? planHostNames
			: planHostNames.filter((hostName) => moduleEntries.some((entry) => entry.hostNames.includes(hostName)));
		// on `local` — only a check that names it: the others check servers
		const checkHostNames = check.host
			? scopeHostNames.filter((hostName) => (hostNames === undefined ? hostName !== LocalHostName : hostNames.includes(hostName)))
			: [];
		const runsOnce = check.run !== undefined && (moduleNames === undefined || scopeHostNames.length > 0);

		return runsOnce || checkHostNames.length > 0 ? [{ name: check.name, runsOnce, hostNames: checkHostNames }] : [];
	})
);

// Hosts in registration order, like everywhere in the plan.
const createHostChoice = (config: ValidatedConfig, tasks: readonly ValidatedTask[]): HostChoice | undefined => (
	tasks.length === 0
		? undefined
		: {
			taskIds: tasks.map((task) => task.id),
			hostNames: config.hosts.map((host) => host.name).filter((hostName) => tasks.some((task) => task.hostNames?.includes(hostName))),
		}
);

interface MatchedRuns {
	readonly runs: readonly SelectedRun[];
	readonly errors: readonly CoreIssue[];
	readonly warnings: readonly CoreText[];
}

interface RunHosts {
	// the hosts of every task that runs anywhere
	readonly hostNamesByTask: ReadonlyMap<string, readonly string[]>;
	readonly hostChoice: HostChoice | undefined;
	readonly errors: readonly CoreIssue[];
	readonly warnings: readonly CoreText[];
}

// Every match of the selectors in their order, filtered by tags; errors of selectors that match nothing.
const matchSelectors = (config: ValidatedConfig, selection: Selection, tasksById: ReadonlyMap<string, ValidatedTask>): MatchedRuns => {
	const errors: CoreIssue[] = [];

	if (selection.selectors.length === 0) {
		errors.push({ code: 'core.plan.no-selectors', params: {} });
	}

	const { matches, unmatchedSelectors, invalidSelectors } = selectTasks(config.tasks, selection.selectors);

	errors.push(
		...invalidSelectors.map((selector): CoreIssue => ({ code: 'core.plan.invalid-selector', params: { selector } })),
		...unmatchedSelectors.map((selector): CoreIssue => ({ code: 'core.plan.unmatched-selector', params: { selector } })),
	);

	const runs = toSelectedRuns(matches, tasksById)
		.filter((run) => filterByTags([run.task], selection.tags, selection.skipTags).length > 0);

	return { runs, errors, warnings: findUselessConfirmations(matches, tasksById) };
};

// Without `--with-deps` a dependency left out of the selection is a warning; `dependsOn` moves runs either way.
const orderSelectedRuns = (
	runs: readonly SelectedRun[],
	tasksById: ReadonlyMap<string, ValidatedTask>,
	withDeps: boolean,
): OrderedRuns => {
	const warnings: CoreText[] = [];

	if (!withDeps) {
		warnings.push(...findMissingDependencies(distinctTasks(runs), new Set(runs.map((run) => run.task.id))));
	}

	const ordered = orderRuns(runs, tasksById, withDeps);

	return { runs: ordered.runs, warnings: [...warnings, ...ordered.warnings] };
};

const assignRunHosts = (config: ValidatedConfig, selection: Selection, runs: readonly SelectedRun[]): RunHosts => {
	const hostFilter = resolveHostFilter(config, selection.hosts);
	const assigned = distinctTasks(runs)
		.map((task): AssignedTask => ({ task, assignment: assignHosts(task, config, hostFilter.hostNames) }));
	const unboundTasks = tasksAssigned(assigned, 'unbound');
	const notLocalTasks = tasksAssigned(assigned, 'notLocal');
	const hostChoice = createHostChoice(config, tasksAssigned(assigned, 'choice'));
	const errors: CoreIssue[] = [...hostFilter.errors];
	const warnings = assigned.flatMap(({ assignment }) => (assignment.kind === 'excluded' ? [assignment.warning] : []));

	if (notLocalTasks.length > 0) {
		errors.push({ code: 'core.plan.not-local', params: { taskIds: notLocalTasks.map((task) => task.id) } });
	}

	if (unboundTasks.length > 0) {
		errors.push({ code: 'core.plan.unbound-tasks', params: { taskIds: unboundTasks.map((task) => task.id) } });
	}

	if (hostChoice) {
		errors.push({ code: 'core.plan.choose-hosts', params: { taskIds: hostChoice.taskIds, hostNames: hostChoice.hostNames } });
	}

	const hostNamesByTask = new Map(assigned.flatMap(({ task, assignment }) => (
		assignment.kind === 'hosted' ? [[task.id, assignment.hostNames] as const] : []
	)));

	return { hostNamesByTask, hostChoice, errors, warnings };
};

// Numbered after the host filter, so the repeats of the plan are `#2`, `#3` without gaps.
const toPlanEntries = (
	runs: readonly SelectedRun[],
	hostNamesByTask: ReadonlyMap<string, readonly string[]>,
): Pick<SelectedEntries, 'confirmedIds' | 'entries'> => {
	const hostedRuns = runs.filter((run) => hostNamesByTask.has(run.task.id));
	const runIds = toRunIds(hostedRuns.map((run) => run.task.id));
	const entries = hostedRuns.map((run, index): PlanEntry => ({
		id: runIds[index],
		task: run.task,
		hostNames: hostNamesByTask.get(run.task.id) ?? [],
	}));
	const confirmedIds = new Set(entries.filter((_, index) => hostedRuns[index].confirmed).map((entry) => entry.id));

	return { entries, confirmedIds };
};

// Modules and tasks by selectors, in the order of the selectors: every match is a run, `dependsOn` alone moves one.
const selectModules = (config: ValidatedConfig, selection: Selection): SelectedEntries => {
	const tasksById = new Map(config.tasks.map((task) => [task.id, task]));
	const matched = matchSelectors(config, selection, tasksById);
	const ordered = orderSelectedRuns(matched.runs, tasksById, selection.withDeps ?? false);
	const hosts = assignRunHosts(config, selection, ordered.runs);
	const { entries, confirmedIds } = toPlanEntries(ordered.runs, hosts.hostNamesByTask);

	return {
		entries,
		confirmedIds,
		warnings: [...matched.warnings, ...ordered.warnings, ...hosts.warnings],
		errors: [...matched.errors, ...hosts.errors],
		hostChoice: hosts.hostChoice,
		flow: undefined,
	};
};

// `-1` — `--start-at` names a run that is not in the plan
const startIndexOf = (entries: readonly PlanEntry[], startAt: string | undefined): number => {
	if (startAt === undefined) {
		return 0;
	}

	return entries.findIndex((entry) => entry.id === startAt);
};

// Hosts in registration order, each with the runs of the plan on it; a host without runs is not in the plan.
const planHosts = (config: ValidatedConfig, planned: readonly PlanEntry[]): PlannedHost[] =>
	config.hosts
		.map((host) => ({
			name: host.name,
			taskIds: planned.filter((entry) => entry.hostNames.includes(host.name)).map((entry) => entry.id),
		}))
		.filter((host) => host.taskIds.length > 0);

// A pure function: no SSH, no secrets, no task code is called; the result is serializable data.
// `cliVars` — `--var` of the run: shown with the vars and checked against the declared ones.
export const createPlan = (config: ValidatedConfig, selection: Selection, cliVars: RunMode['vars'] = {}): Plan => {
	const selected = selection.selectors.some(isFlowSelector) ? selectFlow(config, selection) : selectModules(config, selection);
	const errors: CoreIssue[] = [...selected.errors];
	const startIndex = startIndexOf(selected.entries, selection.startAt);

	if (startIndex === -1) {
		errors.push({ code: 'core.plan.unknown-start-at', params: { runId: selection.startAt ?? '' } });
	}

	const planned = selected.entries.slice(Math.max(startIndex, 0));
	const hosts = planHosts(config, planned);

	if (hosts.length === 0 && errors.length === 0) {
		errors.push({ code: 'core.plan.empty', params: {} });
	}

	const preflight = planPreflight(config, planned, hosts.map((host) => host.name));
	const vars = planVars(config, planned, preflight, cliVars);

	// without tasks every `--var` is unknown: the error about the empty plan is enough
	if (planned.length > 0) {
		errors.push(...vars.errors);
	}

	return {
		selection,
		flow: selected.flow,
		tasks: planned.map((entry) => toPlannedTask(entry, selected.confirmedIds)),
		hosts,
		preflight,
		vars: vars.vars,
		warnings: selected.warnings,
		errors,
		hostChoice: selected.hostChoice,
	};
};
