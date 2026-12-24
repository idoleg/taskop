import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

const NotRegularFile = 2;

/**
 * The text of a file as it is, the last line break included; `null` — no regular file at the path.
 * Unlike an empty file. A file it can't read (no rights) is a failure, not `null`.
 */
export const readFile = defineCommand({
	name: 'read file',
	readOnly: true,
	signature: '[ -f',
	exitCodes: [0, NotRegularFile],
	build: (path: string) => rawShell`[ -f ${path} ] || exit ${NotRegularFile}; cat -- ${path}`,
	parse: ({ stdout, exitCode }): string | null => (exitCode === NotRegularFile ? null : stdout),
});
