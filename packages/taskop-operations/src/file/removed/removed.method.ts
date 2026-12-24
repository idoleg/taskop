import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { pathExists, pathRemove } from 'taskop-shell';

export const fileRemoved = async (ctx: ChangeContext, path: string): Promise<StepResult> =>
	ensure(ctx, {
		name: `removed ${path}`,
		check: async () => !await invoke(ctx, pathExists, path, { quiet: true }),
		apply: async () => {
			await invoke(ctx, pathRemove, path);
		},
	});
