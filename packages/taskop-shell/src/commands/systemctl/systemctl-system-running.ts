import { knownValue } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { SystemState } from './systemctl.types.ts';

const SystemStates: readonly Exclude<SystemState, 'unknown'>[] = [
	'degraded',
	'initializing',
	'maintenance',
	'offline',
	'running',
	'starting',
	'stopping',
];

// every state but `running` exits with 1
const NotRunning = 1;

/** System state once booting has finished (`--wait`): `degraded` — up, but a unit failed. */
export const systemctlSystemRunning = defineCommand({
	name: 'systemctl is-system-running',
	readOnly: true,
	exitCodes: [0, NotRunning],
	build: () => rawShell`systemctl is-system-running --wait`,
	parse: ({ stdout }): SystemState => knownValue(stdout.trim(), SystemStates),
});
