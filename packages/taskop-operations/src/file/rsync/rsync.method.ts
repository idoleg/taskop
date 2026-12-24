import { ensure, rsync } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';

import type { FileRsync } from './rsync.types.ts';

// `rsync --dry-run` decides whether anything differs; the real rsync runs only then
export const fileRsync = (ctx: ChangeContext): FileRsync => async (localDirectory, remoteDirectory, options = {}) =>
	ensure(ctx, {
		name: `rsync ${localDirectory} → ${remoteDirectory}`,
		check: async () => (await rsync(ctx, { localDirectory, remoteDirectory, ...options, dryRun: true })).changes.length === 0,
		apply: async () => (await rsync(ctx, { localDirectory, remoteDirectory, ...options })).changes.length > 0,
	});
