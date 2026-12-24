import type { Stats } from 'node:fs';
import { lstat, readdir, readlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { ask, facts, invoke, log } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';
import { findListing } from 'taskop-shell';
import type { DirectoryListing } from 'taskop-shell';

import { OperationError } from '../../shared/index.ts';

import type { OperationsText } from '../../shared/index.ts';

import type { DirectoryEntry, FilePickOptions } from './pick.types.ts';
import { buildPickOptions, HereValue, isUnder, normalizeRoot, UpValue } from './pick.utils.ts';

interface DirectoryReader {
	readonly list: (directory: string) => Promise<DirectoryListing>;
	// `undefined` — unknown
	readonly home: () => Promise<string | undefined>;
}

const hostReader = (ctx: ChangeContext): DirectoryReader => ({
	list: async (directory): Promise<DirectoryListing> => invoke(ctx, findListing, directory, { quiet: true }),
	// the user of the connection, not root under `become`
	home: async (): Promise<string | undefined> => (await facts(ctx)).user?.home,
});

const entryTypeOf = (stats: Stats): DirectoryEntry['type'] => {
	if (stats.isSymbolicLink()) {
		return 'symlink';
	}

	if (stats.isDirectory()) {
		return 'directory';
	}

	if (stats.isFile()) {
		return 'file';
	}

	return 'other';
};

// an entry removed between `readdir` and `lstat` is left out
const readLocalEntry = async (directory: string, name: string): Promise<DirectoryEntry[]> => {
	const entryPath = path.join(directory, name);
	const stats = await lstat(entryPath).catch(() => undefined);

	if (stats === undefined) {
		return [];
	}

	const type = entryTypeOf(stats);
	const target = type === 'symlink' ? await readlink(entryPath).catch(() => '') : undefined;

	return [{ name, type, size: stats.size, modifiedAt: stats.mtime, target }];
};

// this machine: no command, the same on macOS and Linux
const localReader: DirectoryReader = {
	list: async (directory) => {
		try {
			const names = await readdir(directory);

			return { entries: (await Promise.all(names.map(async (name) => readLocalEntry(directory, name)))).flat() };
		} catch (error) {
			return { error: error instanceof Error ? error.message : String(error) };
		}
	},
	home: async () => Promise.resolve(os.homedir()),
};

export const filePick = async (ctx: ChangeContext, options: FilePickOptions): Promise<string> => {
	const { where, kind, filter, message, nonInteractiveHint } = options;
	const root = normalizeRoot(options.root);
	const reader = where === 'host' ? hostReader(ctx) : localReader;

	// without a terminal the question fails at once, before any command on the host
	if (!ask(ctx).isInteractive) {
		return ask(ctx).select({ message, options: [], nonInteractiveHint });
	}

	const list = async (directory: string): Promise<DirectoryEntry[] | undefined> => {
		const listing = await reader.list(directory);

		if ('entries' in listing) {
			return listing.entries;
		}

		if (directory === root) {
			throw new OperationError('operations.file.pick-unreadable-root', { root, detail: listing.error });
		}

		log(ctx).warn({ code: 'operations.file.pick-unreadable', params: { directory, detail: listing.error } } satisfies OperationsText);

		return undefined;
	};

	// `~/backups` → `/home/deploy/backups`; `undefined` when the home is unknown
	const expandHome = async (start: string): Promise<string | undefined> => {
		const home = await reader.home();

		return home !== undefined && path.posix.isAbsolute(home) ? path.posix.join(home, start.slice(1)) : undefined;
	};

	const resolveStart = async (start: string | undefined): Promise<string> => {
		if (start === undefined) {
			return root;
		}

		const absolute = start === '~' || start.startsWith('~/') ? await expandHome(start) : start;

		if (absolute === undefined || !path.posix.isAbsolute(absolute)) {
			return root;
		}

		const normalized = normalizeRoot(absolute);

		return isUnder(root, normalized) ? normalized : root;
	};

	const browse = async (directory: string): Promise<string> => {
		const atRoot = directory === root;
		const entries = await list(directory);

		if (entries === undefined) {
			return browse(path.posix.dirname(directory));
		}

		const choices = buildPickOptions({ entries, kind, filter, directory, atRoot });

		if (choices.length === 0) {
			throw new OperationError('operations.file.pick-nothing', { root });
		}

		const choice = await ask(ctx).select({
			message: `${message}: ${directory}`,
			options: choices,
			nonInteractiveHint,
			transient: true,
		});

		if (choice === HereValue) {
			return directory;
		}

		if (choice === UpValue) {
			return browse(path.posix.dirname(directory));
		}

		const [type, ...name] = choice.split(':');
		const next = path.posix.join(directory, name.join(':'));

		// a name with `..` or `/` never comes from a listing, but the path must not leave `root` whatever the answer
		if (!isUnder(root, next)) {
			throw new OperationError('operations.file.pick-outside-root', { path: next, root });
		}

		return type === 'directory' ? browse(next) : next;
	};

	const chosen = await browse(await resolveStart(options.start));

	// the steps of the navigation are erased from the terminal, so the answer stays in the log
	log(ctx).info(`${message}: ${chosen}`);

	return chosen;
};
