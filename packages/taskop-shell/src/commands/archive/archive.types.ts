export interface ArchiveArgs {
	// a file or a directory; not `/`
	readonly path: string;
	// tar's `--exclude`: a pattern without `/` is a name anywhere, one with `/` — the end of a path
	readonly exclude?: readonly string[];
}

export interface ContentHash {
	readonly sha256: string;
	readonly files: number;
}
