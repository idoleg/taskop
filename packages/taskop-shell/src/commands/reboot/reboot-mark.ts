import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import { RebootRequiredPath } from './reboot.constants.ts';
import type { RebootMarkArgs } from './reboot.types.ts';

const NotMarked = 1;

/**
 * Whether the host is marked for a reboot; with a `reason` — for this reason. Packages create the mark without our
 * reasons file, so a missing file is «not marked», not the code 2 of `grep`.
 */
export const rebootMarked = defineCommand({
	name: 'reboot marked',
	readOnly: true,
	signature: `test -e ${RebootRequiredPath}`,
	exitCodes: [0, NotMarked],
	build: ({ reasonsPath, reason }: RebootMarkArgs) => (
		reason === undefined
			? rawShell`test -e ${RebootRequiredPath}`
			: rawShell`test -e ${RebootRequiredPath} && test -f ${reasonsPath} && grep -qxF -- ${reason} ${reasonsPath}`
	),
	parse: ({ exitCode }): boolean => exitCode === 0,
});

/** Marks the host for a reboot the way packages do; a `reason` is appended to the reasons. */
export const rebootMark = defineCommand({
	name: 'reboot mark',
	readOnly: false,
	signature: `touch ${RebootRequiredPath}`,
	build: ({ reasonsPath, reason }: RebootMarkArgs) => (
		reason === undefined
			? rawShell`touch ${RebootRequiredPath}`
			: rawShell`touch ${RebootRequiredPath} && printf '%s\\n' ${reason} >> ${reasonsPath}`
	),
});

/** Reboots in two seconds, by a timer of systemd: the command returns before ssh is cut, so it is not a failure. */
export const systemdRunReboot = defineCommand({
	name: 'reboot',
	readOnly: false,
	signature: 'systemd-run --on-active=2',
	build: () => rawShell`systemd-run --on-active=2 systemctl reboot`,
});
