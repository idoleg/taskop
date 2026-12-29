import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

/** Turns the time synchronization of systemd-timesyncd on or off. */
export const timedatectlSetNtp = defineCommand({
	name: 'timedatectl set-ntp',
	readOnly: false,
	build: (enabled: boolean) => rawShell`timedatectl set-ntp ${enabled ? 'true' : 'false'}`,
});

/** Sets the time zone of the host: `Europe/Berlin`, `Etc/UTC`. */
export const timedatectlSetTimezone = defineCommand({
	name: 'timedatectl set-timezone',
	readOnly: false,
	build: (timezone: string) => rawShell`timedatectl set-timezone -- ${timezone}`,
});
