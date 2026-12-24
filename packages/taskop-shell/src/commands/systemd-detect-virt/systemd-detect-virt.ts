import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { singleValue } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

const NoVirtualization = 1;

/**
 * The virtualization the host runs in: `kvm`, `docker`, …, `none` on bare metal (with code 1). An open list of systemd:
 * to show, not to compare. `null` — no systemd-detect-virt.
 */
export const systemdDetectVirt = defineCommand({
	name: 'systemd-detect-virt',
	readOnly: true,
	exitCodes: [0, NoVirtualization, ProgramNotFound],
	build: () => rawShell`systemd-detect-virt`,
	parse: ({ stdout, exitCode }) => singleValue(stdout, exitCode),
});
