import { outputLines } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { defineCommand } from '../define-command.ts';

import type { InterfaceAddresses } from './ip.types.ts';

// `2: eth0    inet 10.0.0.1/24 brd 10.0.0.255 scope global eth0\       valid_lft forever …`
const addAddress = (interfaces: Map<string, InterfaceAddresses>, line: string): Map<string, InterfaceAddresses> => {
	const [, rawName = '', family, cidr = ''] = line.split(/\s+/);

	if (family !== 'inet' && family !== 'inet6') {
		return interfaces;
	}

	const name = rawName.replace(/@.*$/, '');
	const address = cidr.replace(/\/\d+$/, '');
	const known = interfaces.get(name) ?? { name, ipv4: [], ipv6: [] };

	return interfaces.set(name, family === 'inet'
		? { ...known, ipv4: [...known.ipv4, address] }
		: { ...known, ipv6: [...known.ipv6, address] });
};

/** Interfaces that have an address, in the order `ip` lists them; `null` without iproute2. */
export const ipAddresses = defineCommand({
	name: 'ip addr',
	readOnly: true,
	signature: 'ip -o addr show',
	exitCodes: [0, ProgramNotFound],
	build: () => rawShell`ip -o addr show`,
	parse: ({ stdout, exitCode }): InterfaceAddresses[] | null => (
		exitCode === ProgramNotFound
			? null
			: [...outputLines(stdout).reduce(addAddress, new Map<string, InterfaceAddresses>()).values()]
	),
});
