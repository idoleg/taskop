import { parseKeyValue } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { defineCommand } from '../define-command.ts';

import type { KernelState, KernelStatus } from './needrestart.types.ts';

const KernelStatuses: Readonly<Record<string, KernelStatus>> = {
	0: 'unknown',
	1: 'current',
	2: 'abi-upgrade',
	3: 'version-upgrade',
};

/** Whether the running kernel is the newest installed one; `null` without needrestart. Needs root. */
export const needrestartKernel = defineCommand({
	name: 'needrestart kernel',
	readOnly: true,
	signature: 'needrestart -b -k',
	exitCodes: [0, ProgramNotFound],
	build: () => rawShell`needrestart -b -k`,
	// `NEEDRESTART-KCUR: 6.1.0-18-arm64`, `NEEDRESTART-KEXP: …`, `NEEDRESTART-KSTA: 3`
	parse: ({ stdout, exitCode }): KernelState | null => {
		if (exitCode === ProgramNotFound) {
			return null;
		}

		const values = parseKeyValue(stdout, { separator: ':' });

		return {
			status: KernelStatuses[values.get('NEEDRESTART-KSTA') ?? ''] ?? 'unknown',
			running: values.get('NEEDRESTART-KCUR') ?? '',
			expected: values.get('NEEDRESTART-KEXP') ?? null,
		};
	},
});
