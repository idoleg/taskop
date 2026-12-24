import { OutputFormatError } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { Uname } from './uname.types.ts';

/** The hostname, the kernel and the architecture of the machine; uname prints them in this order whatever the flags. */
export const uname = defineCommand({
	name: 'uname',
	readOnly: true,
	build: () => rawShell`uname -nrm`,
	parse: ({ stdout }): Uname => {
		const [nodename, kernelRelease, machine, ...rest] = stdout.trim().split(/\s+/);

		if (machine === undefined || rest.length > 0) {
			throw new OutputFormatError('shell.output.uname-fields', {});
		}

		return { nodename, kernelRelease, machine };
	},
});
