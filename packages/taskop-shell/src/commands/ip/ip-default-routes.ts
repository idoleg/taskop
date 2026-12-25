import { outputLines } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { defineCommand } from '../define-command.ts';

import type { Route } from './ip.types.ts';

// `default via 10.0.0.1 dev eth0 proto dhcp metric 100`, `default dev wg0 scope link`
const parseRoute = (line: string): Route[] => {
	const fields = line.trim().split(/\s+/);
	const valueAfter = (name: string): string | undefined => {
		const index = fields.indexOf(name);

		return index === -1 ? undefined : fields[index + 1];
	};
	const device = valueAfter('dev');

	if (device === undefined) {
		return [];
	}

	return [{ interface: device, gateway: valueAfter('via') ?? null }];
};

/** IPv4 default routes in the order `ip` lists them: the first one is used; `null` without iproute2. */
export const ipDefaultRoutes = defineCommand({
	name: 'ip route',
	readOnly: true,
	signature: 'ip route show default',
	exitCodes: [0, ProgramNotFound],
	build: () => rawShell`ip route show default`,
	parse: ({ stdout, exitCode }): Route[] | null => (exitCode === ProgramNotFound ? null : outputLines(stdout).flatMap(parseRoute)),
});
