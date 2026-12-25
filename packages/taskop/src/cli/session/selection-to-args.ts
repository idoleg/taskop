import type { RunMode, Selection } from 'taskop-core/client';
import { quoteShellArgument } from 'taskop-shell/quote';

const formatTimeout = (timeoutMs: number): string => `${timeoutMs}ms`;

const listOption = (flag: string, values: readonly string[] | undefined): string[] => (
	values && values.length > 0 ? [flag, values.join(',')] : []
);

const flag = (name: string, enabled: boolean): string[] => (enabled ? [name] : []);

/** Builds the arguments of the equivalent non-interactive command: the reverse of `toSelection` and `toRunMode`. */
export const selectionToArgs = (selection: Selection, mode: RunMode): string[] => [
	'run',
	...selection.selectors,
	...listOption('--hosts', selection.hosts),
	...listOption('--tags', selection.tags),
	...listOption('--skip-tags', selection.skipTags),
	...(selection.startAt === undefined ? [] : ['--start-at', selection.startAt]),
	...flag('--with-deps', selection.withDeps ?? false),
	...flag('--check', mode.check),
	...flag('--diff', mode.diff),
	...flag('--step', mode.step),
	...flag('--fail-fast', mode.failFast),
	...flag('--force-deferred', mode.forceDeferred),
	...flag('--bootstrap', mode.bootstrap),
	...flag('--preflight-only', mode.preflightOnly),
	...flag('--skip-preflight', mode.skipPreflight),
	// parallel hosts: disabled until implemented
	// ...(mode.parallel === 1 ? [] : ['--parallel', String(mode.parallel)]),
	...(mode.timeoutMs === undefined ? [] : ['--timeout', formatTimeout(mode.timeoutMs)]),
	...Object.entries(mode.vars).flatMap(([key, value]) => ['--var', `${key}=${value}`]),
];

// Quoted for a shell: `docker:*` would be a glob, `docker:restart!` a history expansion in zsh, a value of `--var` is any text.
export const selectionToCommandLine = (selection: Selection, mode: RunMode): string =>
	['taskop', ...selectionToArgs(selection, mode).map(quoteShellArgument)].join(' ');
