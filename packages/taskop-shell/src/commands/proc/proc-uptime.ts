import { outputLines } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { outputNumber } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

import type { Uptime } from './proc.types.ts';

/** How long the host runs. The time of the host comes along: the moment of the boot doesn't depend on the clock of this machine. */
export const procUptime = defineCommand({
	name: 'uptime',
	readOnly: true,
	signature: 'cat /proc/uptime',
	build: () => rawShell`cat /proc/uptime && date +%s`,
	// `350735.47 1384955.81` — seconds since the boot and idle seconds of all CPUs, then the unix time of the host
	parse: ({ stdout }): Uptime => {
		const [uptimeLine = '', nowLine] = outputLines(stdout);
		const seconds = Math.floor(outputNumber(uptimeLine.trim().split(/\s+/)[0], '/proc/uptime'));

		return { seconds, bootedAt: new Date((outputNumber(nowLine, 'date +%s') - seconds) * 1000) };
	},
});
