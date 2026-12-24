import { OutputFormatError } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

/** The id of the current boot of the kernel: another one — the host has rebooted. */
export const procBootId = defineCommand({
	name: 'boot id',
	readOnly: true,
	signature: 'cat /proc/sys/kernel/random/boot_id',
	build: () => rawShell`cat /proc/sys/kernel/random/boot_id`,
	parse: ({ stdout }): string => {
		const bootId = stdout.trim();

		if (bootId === '') {
			throw new OutputFormatError('shell.output.empty-boot-id', {});
		}

		return bootId;
	},
});
