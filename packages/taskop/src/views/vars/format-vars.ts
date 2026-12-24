import type { InspectedHostVars, InspectedVar, InspectedVars } from 'taskop-core/client';

import { formatVarRows } from '../../format/index.ts';
import { cliText, renderText } from '../../messages/index.ts';

import type { Colors, ConsoleTheme } from '../../format/index.ts';
import { joinBlocks } from '../join-blocks.ts';
import type { ViewOptions } from '../views.types.ts';

const formatVars = (vars: readonly InspectedVar[], colors: Colors): string[] => {
	if (vars.length === 0) {
		return [colors.dim(`  ${cliText('cli.vars.none')}`)];
	}

	const rows = vars
		.map(({ key, value, level }) => ({ key, value, source: cliText('cli.var-level', { level }) }));

	return formatVarRows(rows, '  ', colors);
};

// The vars of the host by key with the level they come from, then the declared vars of each selected task on it.
const formatHost = (host: InspectedHostVars, theme: ConsoleTheme): string[] => {
	const { colors } = theme;
	const hostName = theme.hostName(host.hostName);

	return [
		colors.bold(`vars ${hostName}:`),
		...(host.resolved ? formatVars(host.vars, colors) : []),
		...host.errors.map((error) => colors.red(`  ✗ ${renderText(error)}`)),
		...host.tasks.flatMap((task) => [
			colors.bold(`${hostName} ${task.taskId}:`),
			...formatVars(task.vars, colors),
			...task.errors.map((error) => colors.red(`  ✗ ${renderText(error)}`)),
		]),
	];
};

/** The block of one host of `taskop vars`, to show a host as soon as it is resolved; register the hosts first for stable colors. */
export const formatVarsHost = (host: InspectedHostVars, { theme }: ViewOptions): string[] => formatHost(host, theme);

/** The lines of `taskop vars`: a block per host. */
export const formatInspectedVars = (inspected: InspectedVars, { theme }: ViewOptions): string[] => {
	theme.registerHosts(inspected.hosts.map((host) => host.hostName));

	return joinBlocks(inspected.hosts, (host) => formatHost(host, theme));
};
