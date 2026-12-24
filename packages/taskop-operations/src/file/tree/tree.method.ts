import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { ensure, invoke, maxStatus } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import {
	directoryEnsure,
	fileHashes,
	fileRemove,
	filesCopy,
	filesMove,
	fileWrite,
	pathRemove,
	readFile as readRemoteFile,
} from 'taskop-shell';
import { glob } from 'tinyglobby';

import { fileContent } from '../content/content.method.ts';
import { createContentPatch, sha256 } from '../file.utils.ts';
import type { FileRsync } from '../rsync/rsync.types.ts';

import type { FileTreeOptions, FileTreeResult, LocalTreeFile, TreeFileResult, TreeManifest, TreePlan } from './tree.types.ts';
import {
	assertGeneratedPaths,
	createManifest,
	manifestsEqual,
	ownedDirectories,
	parseManifest,
	planTree,
	serializeManifest,
	stagingDirectoryFor,
} from './tree.utils.ts';

const Quietly = { quiet: true };

interface LocalFile extends LocalTreeFile {
	readonly content: Buffer;
	readonly mode: string;
}

const readLocalFiles = async (options: FileTreeOptions): Promise<LocalFile[]> => {
	const rsyncDirectories = options.rsyncDirectories ?? [];
	const paths = await glob([...(options.include ?? ['**/*'])], {
		cwd: options.localDirectory,
		ignore: [...(options.exclude ?? []), ...rsyncDirectories.flatMap((directory) => [directory, `${directory}/**`])],
		dot: true,
		onlyFiles: true,
	});

	return Promise.all(paths.sort().map(async (relativePath) => {
		const absolutePath = path.join(options.localDirectory, relativePath);
		const [content, stats] = await Promise.all([readFile(absolutePath), stat(absolutePath)]);

		// executable files stay executable on the host
		return { path: relativePath, content, sha256: sha256(content), mode: (stats.mode & 0o111) === 0 ? '0644' : '0755' };
	}));
};

// Checked before any command, so a wrong path never reaches the host.
const readTreeFiles = async (options: FileTreeOptions): Promise<LocalFile[]> => {
	const localFiles = await readLocalFiles(options);
	const generated = options.files ?? [];

	assertGeneratedPaths(generated.map((file) => file.path), localFiles.map((file) => file.path));

	return [
		...localFiles,
		...generated.map((file): LocalFile => {
			const content = Buffer.from(file.content);

			return { path: file.path, content, sha256: sha256(content), mode: file.mode ?? '0644' };
		}),
	];
};

// One by one: the steps keep a stable order and uploads don't compete for the ssh connection.
const mapSequentially = async <Item, Result>(items: readonly Item[], map: (item: Item) => Promise<Result>): Promise<Result[]> => (
	items.reduce<Promise<Result[]>>(async (previous, item) => [...await previous, await map(item)], Promise.resolve([]))
);

const remotePathOf = (options: FileTreeOptions, relativePath: string): string => path.posix.join(options.remoteDirectory, relativePath);

// The decision is already made by the plan: the step exists to report the file and to skip `apply` in `--check`.
const planned = async (): Promise<boolean> => Promise.resolve(false);

// A step per new or modified file: in `--check` it shows what would change (with diff), otherwise it uploads into staging.
const stageFile = async (ctx: ChangeContext, options: FileTreeOptions, file: LocalFile, isNew: boolean): Promise<TreeFileResult> => {
	const stagingDirectory = stagingDirectoryFor(options.remoteDirectory);
	const result = await ensure(ctx, {
		name: `${isNew ? 'new file' : 'file'} ${remotePathOf(options, file.path)}`,
		check: planned,
		diff: async () => {
			const previous = isNew ? null : await invoke(ctx, readRemoteFile, remotePathOf(options, file.path), Quietly);

			return createContentPatch(file.path, previous ?? '', file.content);
		},
		apply: async () => {
			await invoke(
				ctx,
				fileWrite,
				{ path: `${stagingDirectory}/${file.path}`, mode: file.mode, owner: options.owner, parents: true },
				{ input: file.content, quiet: true },
			);
		},
	});

	return { path: file.path, status: result.status, diff: result.diff };
};

const removeTarget = async (
	ctx: ChangeContext,
	options: FileTreeOptions,
	relativePath: string,
	isDirectory: boolean,
): Promise<TreeFileResult> => {
	const target = remotePathOf(options, relativePath);
	const result = await ensure(ctx, {
		name: `removed ${target}`,
		check: planned,
		apply: async () => {
			await invoke(ctx, isDirectory ? pathRemove : fileRemove, target);
		},
	});

	return { path: isDirectory ? `${relativePath}/` : relativePath, status: result.status, removed: true };
};

// Validation and replacement in one step, so `--check` skips both: there is no staging copy to validate.
const applyStaging = async (ctx: ChangeContext, options: FileTreeOptions, changedPaths: readonly string[]): Promise<StepResult> => {
	const stagingDirectory = stagingDirectoryFor(options.remoteDirectory);

	return ensure(ctx, {
		name: `apply ${options.remoteDirectory}`,
		check: planned,
		apply: async () => {
			try {
				await options.validate?.(stagingDirectory);
			} catch (error) {
				await invoke(ctx, pathRemove, stagingDirectory, { ignoreErrors: true, quiet: true });

				throw error;
			}

			await invoke(ctx, filesMove, {
				from: stagingDirectory,
				to: options.remoteDirectory,
				paths: changedPaths,
				owner: options.owner,
				ownedDirectories: ownedDirectories(options.remoteDirectory, changedPaths),
			});
		},
	});
};

const writeManifest = async (ctx: ChangeContext, options: FileTreeOptions, content: string): Promise<void> => {
	const manifestDirectory = path.posix.dirname(options.manifest);

	await invoke(ctx, directoryEnsure, { path: manifestDirectory, owner: options.owner }, { creates: manifestDirectory });
	await fileContent(ctx, { path: options.manifest, content, owner: options.owner });
};

interface TreeChanges {
	readonly localFiles: readonly LocalFile[];
	readonly previousManifest: TreeManifest;
	readonly plan: TreePlan;
	// added and modified files
	readonly changed: readonly LocalFile[];
}

interface StagedTree {
	readonly staged: readonly TreeFileResult[];
	// the step of `applyStaging`; none when nothing was staged
	readonly applied: readonly StepResult[];
}

const planChanges = async (ctx: ChangeContext, options: FileTreeOptions): Promise<TreeChanges> => {
	const localFiles = await readTreeFiles(options);
	const localPaths = localFiles.map((file) => file.path);
	// without paths `sha256sum` would read stdin
	const hashes = localPaths.length > 0
		? await invoke(ctx, fileHashes, { directory: options.remoteDirectory, paths: localPaths }, Quietly)
		: new Map<string, string>();
	const previousManifest = parseManifest(await invoke(ctx, readRemoteFile, options.manifest, Quietly) ?? '');
	const plan = planTree(localFiles, hashes, previousManifest, options.rsyncDirectories ?? []);
	const changed = localFiles.filter((file) => plan.added.includes(file.path) || plan.modified.includes(file.path));

	return { localFiles, previousManifest, plan, changed };
};

// The unchanged files are copied into staging first, so the staging directory becomes the whole new tree.
const stageChanges = async (ctx: ChangeContext, options: FileTreeOptions, { plan, changed }: TreeChanges): Promise<StagedTree> => {
	const stagingNeeded = changed.length > 0 || plan.removed.length > 0;

	if (stagingNeeded) {
		const stagingDirectory = stagingDirectoryFor(options.remoteDirectory);

		await invoke(ctx, filesCopy, { from: options.remoteDirectory, to: stagingDirectory, paths: plan.unchanged }, Quietly);
	}

	const staged = await mapSequentially(changed, async (file) => stageFile(ctx, options, file, plan.added.includes(file.path)));
	const applied = stagingNeeded ? [await applyStaging(ctx, options, changed.map((file) => file.path))] : [];

	return { staged, applied };
};

const removeTargets = async (ctx: ChangeContext, options: FileTreeOptions, plan: TreePlan): Promise<TreeFileResult[]> => [
	...await mapSequentially(plan.removed, async (removedPath) => removeTarget(ctx, options, removedPath, false)),
	...await mapSequentially(plan.removedDirectories, async (directory) => removeTarget(ctx, options, directory, true)),
];

const syncDirectories = async (options: FileTreeOptions, directoryRsync: FileRsync): Promise<TreeFileResult[]> =>
	mapSequentially(
		options.rsyncDirectories ?? [],
		async (directory): Promise<TreeFileResult> => {
			const localDirectory = path.join(options.localDirectory, directory);
			const result = await directoryRsync(localDirectory, remotePathOf(options, directory), { delete: true });

			return { path: `${directory}/`, status: result.status };
		},
	);

const updateManifest = async (ctx: ChangeContext, options: FileTreeOptions, changes: TreeChanges): Promise<void> => {
	const manifest = createManifest(changes.localFiles, options.rsyncDirectories ?? []);

	if (!manifestsEqual(manifest, changes.previousManifest)) {
		await writeManifest(ctx, options, serializeManifest(manifest, new Date()));
	}
};

// Upload a directory file by file: staging → validate → mv → delete by manifest.
export const fileTree = async (ctx: ChangeContext, options: FileTreeOptions, directoryRsync: FileRsync): Promise<FileTreeResult> => {
	const changes = await planChanges(ctx, options);
	const { staged, applied } = await stageChanges(ctx, options, changes);
	const removed = await removeTargets(ctx, options, changes.plan);
	const synced = await syncDirectories(options, directoryRsync);

	await updateManifest(ctx, options, changes);

	const files: TreeFileResult[] = [
		...changes.plan.unchanged.map((filePath): TreeFileResult => ({ path: filePath, status: 'ok' })),
		...staged,
		...removed,
		...synced,
	];
	const status = maxStatus([...files, ...applied].map((result) => result.status));

	return {
		status,
		changed: status === 'changed',
		files: files.sort((left, right) => left.path.localeCompare(right.path)),
		changedPaths: changes.changed.map((file) => file.path),
		removedPaths: changes.plan.removed,
	};
};
