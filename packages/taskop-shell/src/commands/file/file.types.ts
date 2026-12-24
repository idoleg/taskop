/** The mode and the owner of a path, as `stat` prints them. */
export interface PathAttributes {
	// octal without leading zeros, as `stat -c %a` prints it: `600`
	readonly mode: string;
	readonly owner: string;
	readonly group: string;
}

/** A file on the host: the hash of its content and its attributes. */
export interface FileState extends PathAttributes {
	readonly sha256: string;
}

/** A path that should be a directory: whether it is one, and its attributes. */
export interface DirectoryState extends PathAttributes {
	// `false` — something else is at the path (a file, a socket)
	readonly isDirectory: boolean;
}

/** `mode` and `owner` as `chmod` and `chown` take them: `0644`, `deploy:deploy`. */
export interface PathAttributeOptions {
	readonly mode?: string;
	readonly owner?: string;
}

export interface FileWriteOptions extends PathAttributeOptions {
	readonly path: string;
	// creates the missing parent directories
	readonly parents?: boolean;
}

export interface FileReplaceOptions {
	// the new content, moved into place
	readonly source: string;
	readonly target: string;
	// a copy of the previous file, only if there was one
	readonly backup?: string;
}

export interface DirectoryEnsureOptions extends PathAttributeOptions {
	readonly path: string;
}

/** An entry of a directory listing. */
export interface DirectoryEntry {
	readonly name: string;
	readonly type: DirectoryEntryType;
	readonly size: number;
	readonly modifiedAt: Date;
	// only for a symlink: where it points, as written in it
	readonly target?: string;
}

export type DirectoryEntryType = 'directory' | 'file' | 'other' | 'symlink';

/** A listing, or the reason `find` could not read the directory (no such directory, no rights). */
export type DirectoryListing = { readonly entries: DirectoryEntry[] } | { readonly error: string };

export interface FileHashesOptions {
	readonly directory: string;
	// relative to `directory`
	readonly paths: readonly string[];
}

export interface FilesCopyOptions {
	readonly from: string;
	// recreated empty, then gets the files with their parent directories
	readonly to: string;
	// relative to `from`
	readonly paths: readonly string[];
}

export interface FilesMoveOptions {
	readonly from: string;
	readonly to: string;
	// relative to both directories
	readonly paths: readonly string[];
	// `chown` of these directories (not recursive), after the move
	readonly owner?: string;
	readonly ownedDirectories?: readonly string[];
}
