import type { StepResult } from 'taskop-core';

import type { FileBlockOptions } from './block/block.types.ts';
import type { FileContentOptions } from './content/content.types.ts';
import type { FileDirectoryOptions } from './directory/directory.types.ts';
import type { FileLineOptions } from './line/line.types.ts';
import type { FilePickOptions } from './pick/pick.types.ts';
import type { FileRsync } from './rsync/rsync.types.ts';
import type { FileTreeOptions, FileTreeResult } from './tree/tree.types.ts';

export interface FileApi {
	/**
	 * A file with exactly this content, and the mode and owner when given: compared by sha256, written to a temporary
	 * file, checked by `validate` and moved into place, so a failure keeps the original as it was; `--diff` shows the change.
	 * @example
	 * await file(ctx).content({
	 * 	path: '/etc/nginx/conf.d/app.conf',
	 * 	content: nginxConfig,
	 * 	mode: '0644',
	 * 	validate: async (temporaryPath) => remote(ctx, { readOnly: true })`nginx -t -c ${temporaryPath}`,
	 * });
	 */
	content: (options: FileContentOptions) => Promise<StepResult>;
	/**
	 * One line of an existing file, like `lineinfile` of Ansible; the mode and owner of the file are kept.
	 * @example
	 * await file(ctx).line({ path: '/etc/ssh/sshd_config', match: /^#?PasswordAuthentication\s/, line: 'PasswordAuthentication no' });
	 */
	line: (options: FileLineOptions) => Promise<StepResult>;
	/**
	 * A block of an existing file between `# BEGIN taskop: <name>` and `# END taskop: <name>`, like `blockinfile` of Ansible.
	 * @example
	 * await file(ctx).block({ path: '/etc/hosts', name: 'internal', content: '10.0.0.5 db.internal\n10.0.0.6 cache.internal' });
	 */
	block: (options: FileBlockOptions) => Promise<StepResult>;
	/** A directory with its parents, and its mode and owner when given (not recursive); a file in its place is an error. */
	directory: (options: FileDirectoryOptions) => Promise<StepResult>;
	/** Nothing at the path: a file, a symlink or a directory with its content is removed; `ok` when there is none. */
	removed: (path: string) => Promise<StepResult>;
	/** A local directory copied to the host with rsync; a dry run decides whether anything differs, `ok` when nothing. */
	rsync: FileRsync;
	/**
	 * A local directory uploaded file by file: changed files go to a staging copy of the whole tree, `validate` checks it,
	 * then they are moved into place. Only files listed in the remote `manifest` are ever deleted. `changedPaths` of the
	 * result tell deferred actions what to restart.
	 * @example
	 * const { changedPaths } = await file(ctx).tree({
	 * 	localDirectory: localPath(ctx, 'deployments/app'),
	 * 	remoteDirectory: '/srv/app',
	 * 	owner: 'deploy',
	 * 	manifest: '/srv/app/.taskop/manifest.json',
	 * 	validate: async (stagingDirectory) => docker(ctx).composeConfig({ projectDirectory: stagingDirectory }),
	 * });
	 */
	tree: (options: FileTreeOptions) => Promise<FileTreeResult>;
	/**
	 * A question per step of the navigation, in tasks and deferred actions; the chosen path is absolute and under `root`.
	 * Without a terminal it fails with `nonInteractiveHint`: give the path as a var instead.
	 * @example
	 * const dump = await file(ctx).pick({
	 * 	where: 'host',
	 * 	root: '/srv/backups',
	 * 	kind: 'file',
	 * 	filter: ['*.sql.gz'],
	 * 	message: 'Dump to restore',
	 * 	nonInteractiveHint: 'Set the dump: --var dump=/srv/backups/app.sql.gz',
	 * });
	 */
	pick: (options: FilePickOptions) => Promise<string>;
}

export interface RemoteFileState {
	readonly sha256: string;
	// octal without leading zeros, as `stat -c %a` prints it: '600'
	readonly mode: string;
	readonly owner: string;
	readonly group: string;
}

export interface RemoteDirectoryState {
	readonly isDirectory: boolean;
	readonly mode: string;
	readonly owner: string;
	readonly group: string;
}
