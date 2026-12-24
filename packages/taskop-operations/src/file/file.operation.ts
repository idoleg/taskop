import { defineOperation } from 'taskop-core';

import { fileBlock } from './block/block.method.ts';
import { fileContent } from './content/content.method.ts';
import { fileDirectory } from './directory/directory.method.ts';
import type { FileApi } from './file.types.ts';
import { fileLine } from './line/line.method.ts';
import { filePick } from './pick/pick.method.ts';
import { fileRemoved } from './removed/removed.method.ts';
import { fileRsync } from './rsync/rsync.method.ts';
import { fileTree } from './tree/tree.method.ts';

/** Files and directories of the host: content, lines and blocks, whole trees, rsync, and a path chosen interactively. */
export const file = defineOperation((ctx): FileApi => {
	const directoryRsync = fileRsync(ctx);

	return {
		content: async (options) => fileContent(ctx, options),
		line: async (options) => fileLine(ctx, options),
		block: async (options) => fileBlock(ctx, options),
		directory: async (options) => fileDirectory(ctx, options),
		removed: async (path) => fileRemoved(ctx, path),
		rsync: directoryRsync,
		tree: async (options) => fileTree(ctx, options, directoryRsync),
		pick: async (options) => filePick(ctx, options),
	};
});
