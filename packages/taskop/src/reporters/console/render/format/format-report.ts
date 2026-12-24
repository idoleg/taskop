import type { HostResult, RunResult, RunState, TimedStep } from 'taskop-core/client';

import { truncate } from '../../../../format/index.ts';
import { cliText, renderError } from '../../../../messages/index.ts';

import { CounterStatuses, StepNameLength } from '../../console-reporter.constants.ts';

import type { ConsoleTheme } from '../../../../format/index.ts';

const indentLines = (text: string, indent: string): string[] => text.split('\n').map((line) => `${indent}${line}`);

//// Hosts

const formatCounters = (host: HostResult, check: boolean, theme: ConsoleTheme): string =>
	CounterStatuses
		// `would-change` is only meaningful in `--check`
		.filter((status) => status !== 'would-change' || check || host.counters[status] > 0)
		.map((status) => {
			const text = `${status}=${host.counters[status]}`;

			return host.counters[status] > 0 ? theme.status(status, text) : theme.colors.dim(text);
		})
		.join('  ');

const formatDeferred = (host: HostResult, theme: ConsoleTheme): string => {
	if (host.deferred.requested.length === 0) {
		return '';
	}

	const actions = host.deferred.requested.map((name) => (
		host.deferred.executed.includes(name) ? name : theme.colors.dim(cliText('cli.report.not-executed', { name }))
	));

	return `  ${cliText('cli.report.deferred', { actions: actions.join(', ') })}`;
};

const formatHost = (host: HostResult, check: boolean, theme: ConsoleTheme): string[] => {
	// «tasks:» — the counters are of tasks and deferred actions, not of commands
	const counters = `${cliText('cli.report.tasks')} ${formatCounters(host, check, theme)}`;
	const summary = `${theme.symbol(host.status)} ${counters}  ${theme.duration(host.durationMs)}`;
	const lines = [`  ${theme.host(host.name)} ${summary}${formatDeferred(host, theme)}`];

	if (host.error) {
		lines.push(...indentLines(theme.colors.red(`${host.error.name}: ${renderError(host.error)}`), '      '));
	}

	return lines;
};

//// Slowest steps

const formatSlowStep = (step: TimedStep, theme: ConsoleTheme): string => {
	const owner = step.taskId ?? (step.actionName === undefined ? '' : `deferred ${step.actionName}`);

	return `  ${theme.duration(step.durationMs)}  ${theme.host(step.hostName)} ${owner}  ${truncate(step.name, StepNameLength)}`;
};

export interface ReportOptions {
	// `--slowest`: the slowest steps of the run; every command is a step of its own
	readonly slowest: boolean;
}

const formatSlowestSteps = (steps: readonly TimedStep[], { slowest }: ReportOptions, theme: ConsoleTheme): string[] => {
	if (!slowest || steps.length === 0) {
		return [];
	}

	return [
		theme.colors.bold(cliText('cli.report.slowest')),
		...steps.map((step) => formatSlowStep(step, theme)),
	];
};

//// Report

// why the tasks didn't run to the end
const formatRunNotes = ({ preflightFailed, aborted }: RunResult, { colors }: ConsoleTheme): string[] => {
	const notes: string[] = [];

	if (preflightFailed) {
		notes.push(colors.red(cliText('cli.report.preflight-failed')));
	}

	if (aborted) {
		notes.push(colors.yellow(cliText('cli.report.aborted')));
	}

	return notes;
};

/**
 * The final report of a run: a line per host, then the total time.
 * Built from RunState, like the TUI report: the reporter doesn't count anything itself.
 */
export const formatReport = (state: RunState, theme: ConsoleTheme, options: ReportOptions): string[] => {
	const { result } = state;

	if (!result) {
		return [];
	}

	const check = state.mode?.check ?? false;

	return [
		'',
		theme.colors.bold(cliText('cli.report.title')),
		...result.hosts.flatMap((host) => formatHost(host, check, theme)),
		...formatRunNotes(result, theme),
		cliText('cli.report.total-time', { duration: theme.duration(result.durationMs) }),
		...formatSlowestSteps(state.slowestSteps, options, theme),
	];
};
