import type { ArchiveDownloadOptions, ArchiveDownloadResult } from './download/download.types.ts';

export interface ArchiveApi {
	/**
	 * Downloads a file or a directory of the host as a gzipped tar into `localPath`; the archive is checked with `tar`
	 * before it replaces the file. Always `changed`; in `--check` only the size (and `hashContent`) is read.
	 * @example
	 * const { bytes, sha256 } = await archive(ctx).download({ path: '/srv/app/data', localPath: 'backups/app-data.tar.gz' });
	 */
	download: (options: ArchiveDownloadOptions) => Promise<ArchiveDownloadResult>;
}
