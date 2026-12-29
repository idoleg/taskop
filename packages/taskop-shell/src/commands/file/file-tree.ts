import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';

import type { FileHashesOptions, FilesCopyOptions, FilesMoveOptions } from './file.types.ts';

const MissingFile = 1;

// sha256sum escapes names with `\` or a newline and marks such lines with a leading `\`.
const unescapeHashedPath = (escaped: string): string => (
	escaped.replace(/\\(\\|n)/g, (_, character: string) => (character === 'n' ? '\n' : '\\'))
);

const HashLinePattern = /^(\\?)([0-9a-f]{64}) [ *](.*)$/;

/**
 * sha256 of files of a directory, by their relative path. A missing file, or the whole directory, is left out:
 * the hashes are what is there now. Needs at least one path, without any `sha256sum` would read stdin.
 */
export const fileHashes = defineCommand({
	name: 'sha256sum',
	readOnly: true,
	signature: '[ -d',
	exitCodes: [0, MissingFile],
	build: ({ directory, paths }: FileHashesOptions) => rawShell`[ -d ${directory} ] || exit 0
cd -- ${directory}
sha256sum -- ${paths} 2>/dev/null`,
	parse: ({ stdout }): Map<string, string> => new Map(stdout
		.split('\n')
		.flatMap((line) => {
			const match = HashLinePattern.exec(line);

			return match ? [[match[1] ? unescapeHashedPath(match[3]) : match[3], match[2]] as const] : [];
		})),
});

/** A fresh copy of some files of a directory: `to` is recreated, the files keep their relative paths and attributes. */
export const filesCopy = defineCommand({
	name: 'copy files',
	readOnly: false,
	signature: 'rm -rf',
	build: ({ from, to, paths }: FilesCopyOptions) => (
		paths.length === 0
			? rawShell`rm -rf -- ${to} && mkdir -p -- ${to}`
			: rawShell`rm -rf -- ${to} && mkdir -p -- ${to} && cd -- ${from} && cp -a --parents -- ${paths} ${to}/`
	),
});

/**
 * Moves files between directories, each on its own, so every replacement is atomic; then `chown` of the given
 * directories (not recursive: data and unmanaged files keep their owner) and removes `from`.
 */
export const filesMove = defineCommand({
	name: 'move files',
	readOnly: false,
	signature: 'for file in',
	build: ({ from, to, paths, owner, ownedDirectories = [] }: FilesMoveOptions) => rawShell`for file in ${paths}; do
	mkdir -p -- ${to}/"$(dirname -- "$file")"
	mv -f -- ${from}/"$file" ${to}/"$file"
done
${owner === undefined || ownedDirectories.length === 0 ? rawShell`true` : rawShell`chown -- ${owner} ${ownedDirectories}`}
rm -rf -- ${from}`,
});
