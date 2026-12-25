import { defineCommand, rawShell } from 'taskop-shell';

import type { SymlinkOptions } from './symlink.types.ts';

const NotASymlink = 1;

/** Where a symlink points, as written in it; `null` when nothing is at the path or it is not a symlink. */
export const readSymlink = defineCommand({
	name: 'readlink',
	readOnly: true,
	// readlink exits with 1 for a missing path or a regular file: an answer, not a failure
	exitCodes: [0, NotASymlink],
	build: (path: string) => rawShell`readlink -- ${path}`,
	parse: ({ stdout, exitCode }): string | null => (exitCode === NotASymlink ? null : stdout.trim()),
});

/** Points a symlink at `target`, replacing the link that was there. */
export const pointSymlink = defineCommand({
	name: 'ln -sfn',
	readOnly: false,
	// `-n`: a link to a directory is replaced, not followed into
	build: ({ path, target }: SymlinkOptions) => rawShell`ln -sfn -- ${target} ${path}`,
});
