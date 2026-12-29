import { joinCommands, rawShell } from '../../shell/index.ts';

import type { RawShell } from '../../shell/index.ts';
import { defineCommand } from '../define-command.ts';

import type { DirectoryEnsureOptions, FileReplaceOptions, FileWriteOptions, PathAttributeOptions } from './file.types.ts';

const attributeCommands = (target: string, { mode, owner }: PathAttributeOptions): RawShell[] => [
	...(mode ? [rawShell`chmod -- ${mode} ${target}`] : []),
	...(owner ? [rawShell`chown -- ${owner} ${target}`] : []),
];

/** Writes stdin into a file, then sets its mode and owner. The content goes through stdin: it never appears in argv. */
export const fileWrite = defineCommand({
	name: 'write file',
	readOnly: false,
	signature: 'cat >',
	build: ({ path, parents = false, ...attributes }: FileWriteOptions) => {
		const write = joinCommands([rawShell`cat > ${path}`, ...attributeCommands(path, attributes)]);

		// on a line of its own, so that every script of the command has `cat >` at the start of a line
		return parents
			? rawShell`mkdir -p -- "$(dirname -- ${path})"
${write}`
			: write;
	},
});

/** Moves a file into place in one `rename`; the previous file, if any, is copied to `backup` first. */
export const fileReplace = defineCommand({
	name: 'replace file',
	readOnly: false,
	signature: 'mv -f',
	build: ({ source, target, backup }: FileReplaceOptions) => (
		backup === undefined
			? rawShell`mv -f -- ${source} ${target}`
			// `mv` on a line of its own, so that every script of the command has its signature at the start of a line
			: rawShell`if [ -e ${target} ]; then cp -a -- ${target} ${backup}; fi &&
mv -f -- ${source} ${target}`
	),
});

/** Removes a file; a missing one is not an error. */
export const fileRemove = defineCommand({
	name: 'rm -f',
	readOnly: false,
	build: (path: string) => rawShell`rm -f -- ${path}`,
});

/** Removes whatever is at the path, a directory with its content too. */
export const pathRemove = defineCommand({
	name: 'rm -rf',
	readOnly: false,
	build: (path: string) => rawShell`rm -rf -- ${path}`,
});

/** Creates a directory with its parents, then sets its mode and owner (not recursive). */
export const directoryEnsure = defineCommand({
	name: 'mkdir -p',
	readOnly: false,
	build: ({ path, ...attributes }: DirectoryEnsureOptions) => joinCommands([
		rawShell`mkdir -p -- ${path}`,
		...attributeCommands(path, attributes),
	]),
});
