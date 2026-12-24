import type { Plan, PlannedPreflightCheck, PlannedVar, RunMode, RunRejectedEvent } from 'taskop-core/client';

import { formatVarRows, truncate } from '../../../../format/index.ts';
import { cliText, renderText } from '../../../../messages/index.ts';

import { MaxVarValueLength } from '../../console-reporter.constants.ts';

import type { Colors, ConsoleTheme, VarRow } from '../../../../format/index.ts';

/** The lines of `run.rejected`: the warnings of the plan and the errors that stopped it. */
export const formatRejectedRun = ({ errors, warnings }: RunRejectedEvent, colors: Colors): string[] => [
	...warnings.map((warning) => colors.yellow(`⚠ ${renderText(warning)}`)),
	colors.red(cliText('cli.plan.rejected')),
	...errors.map((error) => colors.red(`- ${renderText(error)}`)),
];

//// Title

const formatModeFlags = (mode: RunMode): string[] => [
	...(mode.check ? ['--check'] : []),
	...(mode.diff ? ['--diff'] : []),
	...(mode.step ? ['--step'] : []),
	...(mode.bootstrap ? ['--bootstrap'] : []),
	...(mode.preflightOnly ? ['--preflight-only'] : []),
	...(mode.skipPreflight ? ['--skip-preflight'] : []),
];

const formatTitle = ({ flow }: Plan, mode: RunMode, colors: Colors): string[] => {
	const name = cliText('cli.plan.title', { flow: flow?.name });
	const flags = formatModeFlags(mode);
	const title = colors.bold(flags.length > 0 ? `${name} (${flags.join(' ')}):` : `${name}:`);

	if (flow?.description === undefined) {
		return [title];
	}

	return [title, colors.dim(`  ${flow.description}`)];
};

//// Hosts and tasks

const formatHosts = ({ hosts, tasks }: Plan, theme: ConsoleTheme): string[] => {
	const dangerousIds = new Set(tasks.filter((task) => task.dangerous !== undefined).map((task) => task.id));

	return hosts.map((host) => {
		const taskIds = host.taskIds.map((taskId) => (dangerousIds.has(taskId) ? theme.colors.yellow(`${taskId}!`) : taskId));

		return `  ${theme.host(host.name)} ${taskIds.join(', ')}`;
	});
};

const formatDangerousTasks = ({ tasks }: Plan, colors: Colors): string[] =>
	tasks
		.filter((task) => task.dangerous !== undefined)
		.map((task) => colors.yellow(`  ! ${task.id} — ${task.dangerous}${task.confirmed ? ` ${cliText('cli.plan.confirmed')}` : ''}`));

//// Checks

const formatCheck = (check: PlannedPreflightCheck): string => (
	check.hostNames.length > 0 ? `${check.name} (${check.hostNames.join(', ')})` : check.name
);

const formatPreflight = ({ preflight }: Plan, mode: RunMode): string[] => {
	if (preflight.length === 0 || mode.skipPreflight) {
		return [];
	}

	return [`  preflight: ${preflight.map(formatCheck).join(', ')}`];
};

//// Vars

const formatVarValue = (entry: PlannedVar): string => {
	switch (entry.kind) {
		case 'function':
			return cliText('cli.plan.var-function');
		case 'unset':
			return cliText('cli.plan.var-unset');
		case 'value':
			return truncate(entry.value ?? '', MaxVarValueLength);
	}
};

const formatVarSource = ({ level, owner }: PlannedVar): string => {
	const label = cliText('cli.var-level', { level });

	return owner === undefined ? label : `${label} ${owner}`;
};

// By key, from the least specific level: `--var` replaces the others everywhere, so they are dimmed.
const toVarRows = (vars: readonly PlannedVar[]): VarRow[] => {
	const overriddenKeys = new Set(vars.filter((entry) => entry.level === 'cli').map((entry) => entry.key));

	return vars.map((entry) => ({
		key: entry.key,
		value: formatVarValue(entry),
		source: formatVarSource(entry),
		overridden: overriddenKeys.has(entry.key) && entry.level !== 'cli',
	}));
};

const formatVars = ({ vars }: Plan, colors: Colors): string[] => {
	if (vars.length === 0) {
		return [];
	}

	return ['', '  vars:', ...formatVarRows(toVarRows(vars), '    ', colors)];
};

////

/** The plan «host × tasks», shown before anything runs; dangerous tasks are marked with `!`. */
export const formatPlan = (plan: Plan, mode: RunMode, theme: ConsoleTheme): string[] => {
	const { colors } = theme;

	theme.registerHosts(plan.hosts.map((host) => host.name));

	return [
		...formatTitle(plan, mode, colors),
		...formatHosts(plan, theme),
		// next to the hosts, where their `!` are
		...formatDangerousTasks(plan, colors),
		...formatPreflight(plan, mode),
		...formatVars(plan, colors),
		...plan.warnings.map((warning) => colors.yellow(`  ⚠ ${renderText(warning)}`)),
		'',
	];
};
