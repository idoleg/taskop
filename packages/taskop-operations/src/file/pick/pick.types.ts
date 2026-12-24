import type { DirectoryEntry as ListedEntry } from 'taskop-shell';

// `local` — this machine, read with `node:fs`
export type PickWhere = 'host' | 'local';

export type PickKind = 'any' | 'directory' | 'file';

export interface FilePickOptions {
	readonly where: PickWhere;
	// absolute; the navigation never goes above it
	readonly root: string;
	// where the navigation begins, `root` by default; `~` and `~/…` — the home of the user of the connection.
	// Outside `root` or unknown — `root`
	readonly start?: string;
	readonly kind: PickKind;
	// files only, folders are always shown: an extension `.sql` or a glob `*.tar.gz`
	readonly filter?: readonly string[];
	readonly message: string;
	// shown without a terminal instead of the question: which `--var` replaces the choice
	readonly nonInteractiveHint: string;
}

// a symlink is never followed: no navigation into it, no size of its target
export type DirectoryEntry = ListedEntry;
