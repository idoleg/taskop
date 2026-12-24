import { parseKeyValue } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { defineCommand } from '../define-command.ts';

import type { TimeSettings } from './timedatectl.types.ts';

const NoTimedated = 1;

/** The time zone and NTP; `null` without timedatectl or systemd-timedated (a container without systemd). */
export const timedatectlShow = defineCommand({
	name: 'timedatectl show',
	readOnly: true,
	exitCodes: [0, NoTimedated, ProgramNotFound],
	build: () => rawShell`timedatectl show`,
	parse: ({ stdout, exitCode }): TimeSettings | null => {
		if (exitCode !== 0) {
			return null;
		}

		const values = parseKeyValue(stdout);

		return {
			timezone: values.get('Timezone') ?? '',
			ntp: values.get('NTP') === 'yes',
			ntpSynchronized: values.get('NTPSynchronized') === 'yes',
		};
	},
});
