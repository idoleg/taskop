import { rawShell } from '../../shell/index.ts';

import { ProgramNotFound } from '../command.constants.ts';
import { parsePasswdEntry } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

import type { PasswdEntry } from './invoking-user.types.ts';

const NoSuchUser = 2;

/**
 * The account of the user who runs the command; through sudo — of the one who called sudo (`SUDO_USER`),
 * not root. `null` — the user is not in passwd, or no getent (not glibc).
 */
export const invokingUser = defineCommand({
	name: 'invoking user',
	readOnly: true,
	signature: 'getent passwd',
	exitCodes: [0, NoSuchUser, ProgramNotFound],
	build: () => rawShell`getent passwd "\${SUDO_USER:-$(id -un)}"`,
	parse: ({ stdout, exitCode }): PasswdEntry | null => (exitCode === 0 ? parsePasswdEntry(stdout.trim()) : null),
});
