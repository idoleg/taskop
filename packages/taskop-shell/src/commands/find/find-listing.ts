import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';
import type { DirectoryEntry, DirectoryEntryType, DirectoryListing } from '../file/file.types.ts';

const FindFailed = 1;

const FindTypes: Readonly<Record<string, DirectoryEntryType>> = { d: 'directory', f: 'file', l: 'symlink' };

const FieldsPerEntry = 3;

const parseEntries = (stdout: string): DirectoryEntry[] => {
	const fields = stdout.split('\0');

	return fields
		.flatMap((_, index) => (
			index % FieldsPerEntry === 0 && index + FieldsPerEntry < fields.length ? [fields.slice(index, index + FieldsPerEntry)] : []
		))
		.flatMap(([meta = '', target = '', name = '']) => {
			const [findType = '', size = '', modifiedAt = ''] = meta.split(' ');
			const type = FindTypes[findType] ?? 'other';

			if (name === '' || Number.isNaN(Number(modifiedAt))) {
				return [];
			}

			return [{
				name,
				type,
				size: Number(size),
				modifiedAt: new Date(Math.floor(Number(modifiedAt) * 1000)),
				target: type === 'symlink' ? target : undefined,
			}];
		});
};

// find has no `--`: a relative path like `-delete` or `(` would be read as its expression.
const startingPoint = (directory: string): string => (directory.startsWith('/') ? directory : `./${directory}`);

/**
 * The entries of a directory, not recursive; a symlink is never followed, but a `directory` that is a symlink is listed.
 * A directory `find` can't read gives its error instead. GNU find: three NUL-ended fields per entry — `type size mtime`,
 * the symlink target, the name — since a name or a target may hold a newline or a tab, never a NUL.
 */
export const findListing = defineCommand({
	name: 'find',
	readOnly: true,
	exitCodes: [0, FindFailed],
	build: (directory: string) =>
		rawShell`find -H ${startingPoint(directory)} -mindepth 1 -maxdepth 1 -printf '%y %s %T@\\0%l\\0%f\\0'`,
	parse: ({ stdout, stderr, exitCode }): DirectoryListing => (
		exitCode === 0 ? { entries: parseEntries(stdout) } : { error: stderr.trim() || `exit code ${exitCode}` }
	),
});
