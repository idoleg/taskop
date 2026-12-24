import { OutputFormatError, parseKeyValue } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { DirectoryState, FileState, PathAttributes } from './file.types.ts';

const requiredValue = (values: ReadonlyMap<string, string>, key: string): string => {
	const value = values.get(key);

	if (value === undefined || value === '') {
		throw new OutputFormatError('shell.output.missing-field', { field: key });
	}

	return value;
};

const readAttributes = (values: ReadonlyMap<string, string>): PathAttributes => ({
	mode: requiredValue(values, 'mode'),
	owner: requiredValue(values, 'owner'),
	group: requiredValue(values, 'group'),
});

/**
 * The hash and the attributes of a file; `null` — nothing at the path.
 * A directory at the path fails the command: `sha256sum` can't read it.
 */
export const fileState = defineCommand({
	name: 'file state',
	readOnly: true,
	// the first line is the same in `directoryState`
	signature: 'sha256="$(sha256sum',
	build: (path: string) => rawShell`[ -e ${path} ] || exit 0
sha256="$(sha256sum < ${path} | cut -d' ' -f1)"
stat --printf "sha256=$sha256\\nmode=%a\\nowner=%U\\ngroup=%G\\n" -- ${path}`,
	parse: ({ stdout }): FileState | null => {
		if (stdout.trim() === '') {
			return null;
		}

		const values = parseKeyValue(stdout);

		return { sha256: requiredValue(values, 'sha256'), ...readAttributes(values) };
	},
});

/** Whether a path is a directory, and its attributes; `null` — nothing at the path. A symlink to a directory is one. */
export const directoryState = defineCommand({
	name: 'directory state',
	readOnly: true,
	signature: 'type=other',
	build: (path: string) => rawShell`[ -e ${path} ] || exit 0
type=other
if [ -d ${path} ]; then type=directory; fi
stat --printf "type=$type\\nmode=%a\\nowner=%U\\ngroup=%G\\n" -- ${path}`,
	parse: ({ stdout }): DirectoryState | null => {
		if (stdout.trim() === '') {
			return null;
		}

		const values = parseKeyValue(stdout);

		return { isDirectory: requiredValue(values, 'type') === 'directory', ...readAttributes(values) };
	},
});

const PathMissing = 1;

/** Whether anything is at the path: a file, a directory, a dangling symlink is not. */
export const pathExists = defineCommand({
	name: 'test -e',
	readOnly: true,
	exitCodes: [0, PathMissing],
	build: (path: string) => rawShell`test -e ${path}`,
	parse: ({ exitCode }): boolean => exitCode === 0,
});

const EmptyOrMissing = 1;

/** Whether a file exists and is not empty: a key downloaded in full, not the empty file of a failed download. */
export const fileNotEmpty = defineCommand({
	name: 'test -s',
	readOnly: true,
	exitCodes: [0, EmptyOrMissing],
	build: (path: string) => rawShell`test -s ${path}`,
	parse: ({ exitCode }): boolean => exitCode === 0,
});

const NotReadable = 1;

/** Whether the user of the command may read the file. */
export const fileReadable = defineCommand({
	name: 'test -r',
	readOnly: true,
	exitCodes: [0, NotReadable],
	build: (path: string) => rawShell`test -r ${path}`,
	parse: ({ exitCode }): boolean => exitCode === 0,
});
