import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

/** Re-reads every file in the sysctl directories, in the same order as at boot. */
export const sysctlSystem = defineCommand({
	name: 'sysctl --system',
	readOnly: false,
	build: () => rawShell`sysctl --system`,
});
