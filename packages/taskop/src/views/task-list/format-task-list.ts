import { FlowPrefix, wrapText } from 'taskop-core/client';
import type { FlowInfo, HostInfo, TaskInfo } from 'taskop-core/client';

import { formatLeader } from '../../format/index.ts';
import { cliText } from '../../messages/index.ts';

import type { Colors, ConsoleTheme } from '../../format/index.ts';
import type { ViewOptions } from '../views.types.ts';

import { FlowStepsIndent, MinTaskDetailsWidth, NarrowTaskIndent } from './task-list.constants.ts';
import type { TaskListData, TaskListOptions } from './task-list.types.ts';

// The colors belong to hosts, as in the output of runs (their palette takes every color statuses leave), and to a danger —
// yellow; tasks and flows are bold, the details dim. Lines are painted after they are wrapped: the colors take no columns,
// but `wrapText` would count them.

const indent = (width: number): string => ' '.repeat(width);

// `name ...... ` up to the column of details: the eye follows the dots to the right line
const withLeader = (text: string, width: number, paint: (text: string) => string, colors: Colors): string => (
	`${paint(text)}${formatLeader(width - text.length, colors.dim)}`
);

const escapeRegExp = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

// names of hosts in a line of text, each in its color
const paintHostNames = (line: string, hostNames: readonly string[], theme: ConsoleTheme): string => {
	if (hostNames.length === 0) {
		return line;
	}

	const pattern = new RegExp(`(?<![\\w-])(${hostNames.map(escapeRegExp).join('|')})(?![\\w-])`, 'g');

	return line.replaceAll(pattern, (hostName) => theme.hostName(hostName));
};

//// Connections

// first: the list itself is long, and this line says whether the next run connects at all
const formatConnections = (connections: readonly string[], theme: ConsoleTheme): string[] => {
	if (connections.length === 0) {
		return [];
	}

	const hosts = connections.map((hostName) => theme.hostName(hostName)).join(', ');

	const title = theme.colors.bold(cliText('cli.list.open-connections'));

	return [`${title} ${hosts} ${theme.colors.dim(cliText('cli.list.close-hint'))}`, ''];
};

//// Hosts

const formatHost = ({ name, jumpHost }: HostInfo): string => (
	jumpHost === undefined ? name : cliText('cli.list.via', { name, jumpHost })
);

// A host per line, descriptions in a column like those of tasks
const formatHosts = ({ hosts, groups }: TaskListData, theme: ConsoleTheme): string[] => {
	const { colors } = theme;
	const hostNames = hosts.map((host) => host.name);
	const labels = hosts.map(formatHost);
	const width = Math.max(0, ...labels.map((label) => label.length));
	const paintLabel = (label: string): string => paintHostNames(label, hostNames, theme);
	const groupList = groups
		.map((group) => `${group.name} (${group.hostNames.map((hostName) => theme.hostName(hostName)).join(', ')})`)
		.join(', ');

	return [
		colors.bold(cliText('cli.list.hosts')),
		...hosts.map((host, index) => (
			host.description === undefined
				? `  ${paintLabel(labels[index])}`
				: `  ${withLeader(labels[index], width, paintLabel, colors)}${host.description}`
		)),
		`${colors.bold(cliText('cli.list.groups'))} ${groupList}`,
	];
};

//// Tasks

const formatTaskHosts = ({ hostNames, chooseHosts }: TaskInfo): string => (
	cliText('cli.list.task-hosts', { hostNames, chosen: chooseHosts === true })
);

// hosts, vars and tags: dim, the hosts in their colors
const paintMeta = (line: string, hostNames: readonly string[], theme: ConsoleTheme): string => (
	theme.colors.dim(paintHostNames(line, hostNames, theme))
);

// the description, hosts with vars and tags, and the danger, wrapped to `width`
const formatTaskDetails = (task: TaskInfo, width: number | undefined, theme: ConsoleTheme): string[] => {
	const tags = task.tags.map((tag) => `#${tag}`);
	const vars = task.vars.map((key) => `--var ${key}`);
	const meta = [formatTaskHosts(task), ...vars, ...tags].join('  ');
	const details: string[] = [];

	if (task.description !== undefined) {
		details.push(...wrapText(task.description, width));
	}

	details.push(...wrapText(meta, width).map((line) => paintMeta(line, task.hostNames ?? [], theme)));

	if (task.dangerous !== undefined) {
		details.push(...wrapText(`! ${task.dangerous}`, width).map((line) => theme.colors.yellow(line)));
	}

	return details;
};

// A block per task: the name, then the details — wrapped to the terminal in a column of their own, so a long line
// never runs under the names.
const formatTask = (task: TaskInfo, label: string, labelWidth: number, { theme, columns }: ViewOptions): string[] => {
	const { colors } = theme;
	const columnIndent = 2 + labelWidth + 2;
	const narrow = columns !== undefined && columns - columnIndent < MinTaskDetailsWidth;
	const detailsIndent = narrow ? NarrowTaskIndent : columnIndent;
	const width = columns === undefined ? undefined : columns - detailsIndent;
	const details = formatTaskDetails(task, width, theme);

	if (narrow) {
		return [`  ${colors.bold(label)}`, ...details.map((line) => `${indent(detailsIndent)}${line}`)];
	}

	const [first, ...rest] = details;

	return [`  ${withLeader(label, labelWidth, colors.bold, colors)}${first}`, ...rest.map((line) => `${indent(detailsIndent)}${line}`)];
};

//// Flows

// the selector in bold, unless wrapping cut it
const paintFlowTitle = (line: string, selector: string, colors: Colors): string => {
	if (!line.startsWith(selector)) {
		return line;
	}

	return `${colors.bold(selector)}${line.slice(selector.length)}`;
};

// Every step numbered: a repeated task is visible as it is, the order is the order of the run.
const formatFlow = (flow: FlowInfo, { theme, columns }: ViewOptions): string[] => {
	const { colors } = theme;
	const selector = `${FlowPrefix}${flow.name}`;
	const title = `${selector}${flow.description === undefined ? '' : ` — ${flow.description}`}`;
	const [firstTitle, ...restTitle] = wrapText(title, columns === undefined ? undefined : columns - FlowStepsIndent);
	const width = String(flow.taskIds.length).length;
	const hosts = flow.hostNames.map((hostName) => theme.hostName(hostName)).join(', ');
	const step = (runId: string, index: number): string => (
		`${indent(FlowStepsIndent)}${colors.dim(`${String(index + 1).padStart(width)}.`)} ${runId}`
	);

	return [
		`  ${paintFlowTitle(firstTitle, selector, colors)}`,
		...restTitle.map((line) => `${indent(FlowStepsIndent)}${line}`),
		`${indent(FlowStepsIndent)}${colors.dim(cliText('cli.list.flow-hosts', { hosts }))}`,
		...flow.runIds.map(step),
	];
};

const formatFlows = (flows: readonly FlowInfo[], view: ViewOptions): string[] => (
	flows.length === 0 ? [] : ['', view.theme.colors.bold(cliText('cli.list.flows')), ...flows.flatMap((flow) => formatFlow(flow, view))]
);

// every task by its id, under one title
const formatFlatTasks = ({ tasks }: TaskListData, view: ViewOptions): string[] => {
	const width = Math.max(0, ...tasks.map((task) => task.id.length));

	return [
		'',
		view.theme.colors.bold(cliText('cli.list.tasks')),
		...tasks.flatMap((task) => formatTask(task, task.id, width, view)),
	];
};

// a block per module with tasks, the tasks by name
const formatTasksTree = ({ tasks, modules }: TaskListData, view: ViewOptions): string[] => {
	const { colors } = view.theme;
	const width = Math.max(0, ...tasks.map((task) => task.name.length));

	return modules.flatMap(({ name: moduleName, description, root, taskIds }) => {
		const moduleTasks = tasks.filter((task) => taskIds.includes(task.id));
		const name = colors.bold(root ? cliText('cli.list.root-tasks') : moduleName);
		const title = description === undefined ? name : `${name} — ${description}`;

		return moduleTasks.length === 0
			? []
			: ['', title, ...moduleTasks.flatMap((task) => formatTask(task, task.name, width, view))];
	});
};

////

/**
 * The lines of `taskop list`: open connections, hosts and groups, tasks (flat or by modules with `tree`), then flows.
 * `columns` — the width of the terminal: lines are wrapped to it; without it (a file, a pipe) nothing is wrapped.
 */
export const formatTaskList = (list: TaskListData, options: TaskListOptions, view: ViewOptions): string[] => {
	const { theme } = view;

	// the colors of hosts don't depend on what is shown first
	theme.registerHosts(list.hosts.map((host) => host.name));

	const tasks = options.tree ? formatTasksTree(list, view) : formatFlatTasks(list, view);

	return [
		...formatConnections(options.connections ?? [], theme),
		...formatHosts(list, theme),
		...tasks,
		...formatFlows(list.flows, view),
	];
};
