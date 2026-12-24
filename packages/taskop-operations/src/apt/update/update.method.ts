import { ensure, invoke, parseDuration } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { aptGetUpdate, aptUpdateAge } from 'taskop-shell';

import type { AptUpdateOptions } from './update.types.ts';

const DefaultCacheValidTime = '1h';

export const aptUpdate = async (ctx: ChangeContext, options: AptUpdateOptions = {}): Promise<StepResult> => {
	const validMs = parseDuration(options.cacheValidTime ?? DefaultCacheValidTime);

	return ensure(ctx, {
		name: 'apt update',
		check: async () => await invoke(ctx, aptUpdateAge, undefined, { quiet: true }) < validMs,
		apply: async () => {
			await invoke(ctx, aptGetUpdate);
		},
	});
};
