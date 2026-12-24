import { defineOperation } from 'taskop-core';

import type { ArchiveApi } from './archive.types.ts';
import { archiveDownload } from './download/download.method.ts';

/** Archives of the host's files downloaded to the machine running `taskop`: backups. */
export const archive = defineOperation((ctx): ArchiveApi => ({
	download: async (options) => archiveDownload(ctx, options),
}));
