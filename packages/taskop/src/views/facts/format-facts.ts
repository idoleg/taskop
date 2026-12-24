import type { CollectedFromHosts, CollectedHost, HostFacts } from 'taskop-core/client';

import { cliText, renderText } from '../../messages/index.ts';

import type { ConsoleTheme } from '../../format/index.ts';
import { joinBlocks } from '../join-blocks.ts';
import type { ViewOptions } from '../views.types.ts';

import { factGroups } from './fact-groups.ts';
import type { FactGroup } from './facts.types.ts';

const formatGroups = (groups: readonly FactGroup[]): string[] => {
	const width = Math.max(0, ...groups.flatMap(({ rows }) => rows.map(([label]) => label.length)));

	return groups.flatMap(({
		title,
		lines = [],
		rows,
	}) => [
		`  ${title}`,
		...lines.map((line) => `    ${line}`),
		...rows.map(([label, text]) => `    ${label.padEnd(width)}  ${text}`),
	]);
};

const formatHost = ({ hostName, value, error }: CollectedHost<HostFacts>, theme: ConsoleTheme): string[] => {
	const { colors } = theme;

	return [
		colors.bold(`facts ${theme.hostName(hostName)}:`),
		...(value ? formatGroups(factGroups(value)) : []),
		...(error === undefined ? [] : [colors.red(`  ✗ ${renderText(error)}`)]),
		...(value === undefined && error === undefined ? [colors.dim(`  ${cliText('cli.facts.not-queried')}`)] : []),
	];
};

/** The block of one host of `taskop facts`, to show a host as soon as it is done; register the hosts first for stable colors. */
export const formatFactsHost = (host: CollectedHost<HostFacts>, { theme }: ViewOptions): string[] => formatHost(host, theme);

/** The lines of `taskop facts`: a block per host. */
export const formatFacts = (collected: CollectedFromHosts<HostFacts>, { theme }: ViewOptions): string[] => {
	theme.registerHosts(collected.hosts.map((host) => host.hostName));

	return joinBlocks(collected.hosts, (host) => formatHost(host, theme));
};
