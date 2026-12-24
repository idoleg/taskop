import path from 'node:path';

import { OperationError } from '../../shared/index.ts';

import type { LocalTreeFile, TreeManifest, TreePlan } from './tree.types.ts';

export const stagingDirectoryFor = (remoteDirectory: string): string => `${remoteDirectory.replace(/\/+$/, '')}.taskop-staging`;

// Only the normalized form, so that `./.env` and `.env` can't be two different files of the manifest.
const isTreePath = (filePath: string): boolean => (
	filePath !== ''
	&& !path.posix.isAbsolute(filePath)
	&& path.posix.normalize(filePath) === filePath
	&& filePath !== '.'
	&& filePath !== '..'
	&& !filePath.startsWith('../')
	&& !filePath.endsWith('/')
);

// A generated file outside the tree or over a local one would make the manifest lie about what is on the host.
export const assertGeneratedPaths = (generatedPaths: readonly string[], localPaths: readonly string[]): void => {
	const invalid = generatedPaths.filter((filePath) => !isTreePath(filePath));
	const duplicated = generatedPaths.filter((filePath, index) => (
		localPaths.includes(filePath) || generatedPaths.indexOf(filePath) !== index
	));

	if (invalid.length > 0) {
		throw new OperationError('operations.file.tree-outside-paths', { paths: invalid });
	}

	if (duplicated.length > 0) {
		throw new OperationError('operations.file.tree-duplicate-paths', { paths: duplicated });
	}
};

// `a/b/c.yml` → `a`, `a/b`: the directories `mkdir -p` may have created for the moved files
export const parentDirectories = (paths: readonly string[]): string[] => {
	const directories = paths.flatMap((filePath) => {
		const segments = path.posix.dirname(filePath)
			.split('/')
			.filter((segment) => segment !== '.');

		return segments.map((_, index) => segments.slice(0, index + 1).join('/'));
	});

	return [...new Set(directories)].sort();
};

// The root of the tree and the directories of the changed files: they get the owner of the tree after the move.
export const ownedDirectories = (remoteDirectory: string, paths: readonly string[]): string[] => [
	remoteDirectory,
	...parentDirectories(paths).map((directory) => path.posix.join(remoteDirectory, directory)),
];

export const EmptyManifest: TreeManifest = { files: {}, directories: [] };

const isStringRecord = (value: unknown): value is Record<string, string> => (
	typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every((item) => typeof item === 'string')
);

// A missing or broken manifest means "nothing was managed yet": then nothing is deleted.
export const parseManifest = (text: string): TreeManifest => {
	if (text.trim() === '') {
		return EmptyManifest;
	}

	try {
		const parsed: unknown = JSON.parse(text);

		if (typeof parsed !== 'object' || parsed === null) {
			return EmptyManifest;
		}

		const { files, directories } = parsed as { files?: unknown; directories?: unknown };

		return {
			files: isStringRecord(files) ? files : {},
			directories: Array.isArray(directories) ? directories.filter((item): item is string => typeof item === 'string') : [],
		};
	} catch {
		return EmptyManifest;
	}
};

export const serializeManifest = (manifest: TreeManifest, appliedAt: Date): string => (
	`${JSON.stringify({ files: manifest.files, directories: manifest.directories, appliedAt: appliedAt.toISOString() }, null, '\t')}\n`
);

export const createManifest = (files: readonly LocalTreeFile[], directories: readonly string[]): TreeManifest => ({
	files: Object.fromEntries(files.map((file) => [file.path, file.sha256])),
	directories: [...directories],
});

// `appliedAt` is ignored: rewriting the manifest only because of the time would make every run `changed`.
export const manifestsEqual = (left: TreeManifest, right: TreeManifest): boolean => (
	JSON.stringify(Object.entries(left.files).sort()) === JSON.stringify(Object.entries(right.files).sort())
	&& JSON.stringify([...left.directories].sort()) === JSON.stringify([...right.directories].sort())
);

// What changed is decided by the real hashes on the host, not by the manifest: a file edited by hand is uploaded again.
export const planTree = (
	localFiles: readonly LocalTreeFile[],
	remoteHashes: ReadonlyMap<string, string>,
	previous: TreeManifest,
	rsyncDirectories: readonly string[],
): TreePlan => {
	const localPaths = new Set(localFiles.map((file) => file.path));

	return {
		unchanged: localFiles.filter((file) => remoteHashes.get(file.path) === file.sha256).map((file) => file.path),
		added: localFiles.filter((file) => !remoteHashes.has(file.path)).map((file) => file.path),
		modified: localFiles
			.filter((file) => remoteHashes.has(file.path) && remoteHashes.get(file.path) !== file.sha256)
			.map((file) => file.path),
		removed: Object.keys(previous.files).filter((filePath) => !localPaths.has(filePath)).sort(),
		removedDirectories: previous.directories.filter((directory) => !rsyncDirectories.includes(directory)),
	};
};
