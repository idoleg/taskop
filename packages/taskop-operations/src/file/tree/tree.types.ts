import type { StructuredPatch } from 'diff';
import type { StepResult, StepStatus } from 'taskop-core';

// A file made in code (e.g. `.env` from vars): staged, validated and tracked by the manifest like a local one
export interface TreeGeneratedFile {
	// relative to the tree
	readonly path: string;
	readonly content: Buffer | string;
	// '0644' by default
	readonly mode?: string;
}

export interface FileTreeOptions {
	readonly localDirectory: string;
	readonly remoteDirectory: string;
	// globs relative to `localDirectory`; everything by default
	readonly include?: readonly string[];
	readonly exclude?: readonly string[];
	readonly files?: readonly TreeGeneratedFile[];
	// 'deploy' or 'deploy:deploy': of uploaded files and of the directories they are moved into
	readonly owner?: string;
	// remote path of the manifest: only files listed there are ever deleted
	readonly manifest: string;
	// receives the staging copy of the whole new tree; failing leaves the host untouched
	readonly validate?: (stagingDirectory: string) => Promise<unknown>;
	// subdirectories copied with rsync as a whole, without per-file diff
	readonly rsyncDirectories?: readonly string[];
}

export interface TreeFileResult {
	// relative to the tree; directories from `rsyncDirectories` end with `/`
	readonly path: string;
	readonly status: StepStatus;
	readonly removed?: true;
	readonly diff?: StructuredPatch;
}

export interface FileTreeResult extends StepResult {
	readonly files: readonly TreeFileResult[];
	// new and modified files (would change in `--check`): what deferred actions react to
	readonly changedPaths: readonly string[];
	readonly removedPaths: readonly string[];
}

export interface TreeManifest {
	// relative path → sha256
	readonly files: Readonly<Record<string, string>>;
	// `rsyncDirectories` are tracked as a whole
	readonly directories: readonly string[];
}

export interface LocalTreeFile {
	readonly path: string;
	readonly sha256: string;
}

export interface TreePlan {
	readonly unchanged: readonly string[];
	readonly added: readonly string[];
	readonly modified: readonly string[];
	// were in the previous manifest and are gone from the new list
	readonly removed: readonly string[];
	readonly removedDirectories: readonly string[];
}
