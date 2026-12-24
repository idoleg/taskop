import { invoke } from 'taskop-core';
import type { HostContext } from 'taskop-core';
import { df } from 'taskop-shell';

import { Quietly } from '../probe.steps.ts';

import type { DiskUsage } from './disk.types.ts';

export const probeDisk = async (ctx: HostContext, path = '/'): Promise<DiskUsage> => {
	const { totalBytes, usedBytes, availableBytes } = await invoke(ctx, df, path, Quietly);

	return {
		path,
		totalBytes,
		usedBytes,
		freeBytes: availableBytes,
		freePercent: (availableBytes / Math.max(usedBytes + availableBytes, 1)) * 100,
	};
};
