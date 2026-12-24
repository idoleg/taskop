import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { ufwEnable as ufwEnableCommand, ufwStatus } from 'taskop-shell';

export const ufwEnable = async (ctx: ChangeContext): Promise<StepResult> =>
	ensure(ctx, {
		name: 'ufw enable',
		check: async () => invoke(ctx, ufwStatus, undefined, { quiet: true }),
		apply: async () => {
			await invoke(ctx, ufwEnableCommand);
		},
	});
