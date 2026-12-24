import type { StepResult } from 'taskop-core';

export interface ArchiveDownloadOptions {
	readonly path: string;
	readonly localPath: string;
	readonly exclude?: readonly string[];
	// before the download, one more full read of `path` on the host: the sha256 of its files (`contentHashCommand`)
	readonly hashContent?: boolean;
}

export interface ArchiveDownloadResult extends StepResult {
	// of the archive; absent in `--check`
	readonly bytes?: number;
	readonly sha256?: string;
	// of the files on the host, with `hashContent`; also in `--check`
	readonly content?: { readonly sha256: string; readonly files: number };
}
