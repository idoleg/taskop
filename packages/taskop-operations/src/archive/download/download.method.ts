import path from 'node:path';

import { download, ensure, invoke, log } from 'taskop-core';
import type { ChangeContext, DownloadResult } from 'taskop-core';
import { duSize, fileContentHash, tarArchive, tarCheck } from 'taskop-shell';
import type { ContentHash } from 'taskop-shell';

import type { OperationsText } from '../../shared/index.ts';

import type { ArchiveDownloadOptions, ArchiveDownloadResult } from './download.types.ts';

const readContentHash = async (ctx: ChangeContext, remotePath: string, exclude: readonly string[] | undefined): Promise<ContentHash> => {
	const content = await invoke(ctx, fileContentHash, { path: remotePath, exclude }, { quiet: true });

	log(ctx).info({
		code: 'operations.archive.content-hash',
		params: { path: remotePath, files: content.files, sha256: content.sha256 },
	} satisfies OperationsText);

	return content;
};

export const archiveDownload = async (
	ctx: ChangeContext,
	{ path: remotePath, localPath, exclude, hashContent = false }: ArchiveDownloadOptions,
): Promise<ArchiveDownloadResult> => {
	// `download` streams stdout into a file, which `invoke` does not: the command goes there as its text
	const command = tarArchive.build({ path: remotePath, exclude });
	let downloaded: DownloadResult | undefined;
	let content: ContentHash | undefined;

	const result = await ensure(ctx, {
		name: `archive ${remotePath}`,
		check: async () => {
			const size = await invoke(ctx, duSize, remotePath, { quiet: true });

			log(ctx).info({ code: 'operations.archive.size', params: { path: remotePath, bytes: size } } satisfies OperationsText);
			content = hashContent ? await readContentHash(ctx, remotePath, exclude) : undefined;

			return false;
		},
		apply: async () => {
			downloaded = await download(ctx, {
				command,
				localPath,
				name: `download ${remotePath} → ${path.basename(localPath)}`,
				validate: async (temporaryPath) => {
					await invoke(ctx, tarCheck, temporaryPath, { where: 'local', quiet: true });
				},
			});
		},
	});

	return {
		...result,
		bytes: downloaded?.bytes,
		sha256: downloaded?.sha256,
		content,
	};
};
