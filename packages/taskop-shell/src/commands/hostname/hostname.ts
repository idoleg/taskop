import { outputLines } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

export interface HostnameState {
	// of the running kernel
	readonly running: string;
	// of /etc/hostname, which the next boot takes; `null` — no such file
	readonly configured: string | null;
}

/** The running hostname and the one in `/etc/hostname`: after a change both must be the new one. */
export const hostname = defineCommand({
	name: 'hostname',
	readOnly: true,
	build: () => rawShell`hostname; cat /etc/hostname 2>/dev/null || true`,
	parse: ({ stdout }): HostnameState => {
		const [running = '', configured] = outputLines(stdout).map((line) => line.trim());

		return { running, configured: configured ?? null };
	},
});

/** Sets the hostname of the running system and /etc/hostname at once; /etc/hosts is not touched. */
export const hostnamectlSetHostname = defineCommand({
	name: 'hostnamectl set-hostname',
	readOnly: false,
	build: (name: string) => rawShell`hostnamectl set-hostname -- ${name}`,
});
