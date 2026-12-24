import { ensure, invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { timedatectlSetTimezone, timedatectlShow } from 'taskop-shell';

export const timezoneSet = async (ctx: ChangeContext, name: string): Promise<StepResult> =>
	ensure(ctx, {
		name: `timezone ${name}`,
		// without timedated the zone is unknown: setting it fails with the error of timedatectl
		check: async () => (await invoke(ctx, timedatectlShow, undefined, { quiet: true }))?.timezone === name,
		apply: async () => {
			await invoke(ctx, timedatectlSetTimezone, name);
		},
	});
