import path from 'node:path';

import { OutputFormatError, outputLines } from '../../output/index.ts';
import { rawShell, ShellArgumentError } from '../../shell/index.ts';

import type { RawShell } from '../../shell/index.ts';
import { outputNumber } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

import type { ArchiveArgs, ContentHash } from './archive.types.ts';

const splitArchivePath = (remotePath: string): { directory: string; basename: string } => {
	const directory = path.posix.dirname(remotePath) || '.';
	const basename = path.posix.basename(remotePath);

	// `tar -C / -- /` would archive absolute names, which unpack over the root of the machine
	if (basename === '' || basename === '.' || basename === '..') {
		throw new ShellArgumentError('shell.archive.invalid-path', { path: remotePath });
	}

	return { directory, basename };
};

/** The size of a file or a directory in bytes, as `du -sb` counts it (apparent size). */
export const duSize = defineCommand({
	name: 'du',
	readOnly: true,
	build: (target: string) => rawShell`du -sb -- ${target}`,
	// `8202	/srv/app`
	parse: ({ stdout }): number => outputNumber(stdout.trim().split(/\s+/, 1)[0], 'size'),
});

// Like tar's unanchored `--exclude`: a pattern without `/` is a name anywhere, one with `/` — the end of a path.
const findExcludeArguments = (exclude: readonly string[]): RawShell[] =>
	exclude.length === 0
		? []
		: [
			rawShell`\\(`,
			...exclude.flatMap((pattern, index) => [
				...(index === 0 ? [] : [rawShell`-o`]),
				pattern.includes('/') ? rawShell`-path ${`*/${pattern}`}` : rawShell`-name ${pattern}`,
			]),
			rawShell`\\) -prune -o`,
		];

const Sha256Pattern = /^[a-f0-9]{64}$/;

/**
 * The sha256 of the manifest `sha256sum` prints for the regular files, sorted by path in the C locale, the paths as
 * in the archive (`app/data/file`); symlinks are not followed. The same on the laptop over the unpacked archive:
 * `find app -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256 | shasum -a 256`.
 */
export const fileContentHash = defineCommand({
	name: 'content hash',
	readOnly: true,
	signature: 'manifest=$(mktemp);',
	build: ({ path: target, exclude = [] }: ArchiveArgs) => {
		const { directory, basename } = splitArchivePath(target);

		return rawShell`
manifest=$(mktemp);
trap 'rm -f "$manifest"' EXIT;
cd -- ${directory};
find ${basename} ${findExcludeArguments(exclude)} -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum -- > "$manifest";
sha256sum < "$manifest" | cut -d ' ' -f 1;
wc -l < "$manifest"`;
	},
	// the hash, then the count of the files
	parse: ({ stdout }): ContentHash => {
		const [sha256 = '', files] = outputLines(stdout).map((line) => line.trim());

		if (!Sha256Pattern.test(sha256)) {
			throw new OutputFormatError('shell.output.no-sha256', {});
		}

		return { sha256, files: outputNumber(files, 'files') };
	},
});

/** Reads a gzipped tar through: a cut or broken archive fails the command. */
export const tarCheck = defineCommand({
	name: 'tar -tzf',
	readOnly: true,
	build: (archivePath: string) => rawShell`tar -tzf ${archivePath} > /dev/null`,
});

/**
 * A gzipped tar of a file or a directory to stdout, for `download` of the core: the names in it are relative to the
 * parent (`app/…`). A file changed while being archived is a warning, not a failure: logs and databases do change.
 */
export const tarArchive = defineCommand({
	name: 'tar',
	readOnly: true,
	signature: 'tar --warning=no-file-changed',
	build: ({ path: target, exclude = [] }: ArchiveArgs) => {
		const { directory, basename } = splitArchivePath(target);
		const excludeArguments = exclude.flatMap((pattern) => [rawShell`--exclude`, rawShell`${pattern}`]);

		return rawShell`
tar --warning=no-file-changed -czf - -C ${directory} ${excludeArguments} -- ${basename} || {
	code=$?;
	if [ "$code" -eq 1 ]; then
		printf '%s\\n' 'tar: files changed while being archived; archive may be inconsistent' >&2;
		exit 0;
	fi;
	exit "$code";
}`;
	},
});
