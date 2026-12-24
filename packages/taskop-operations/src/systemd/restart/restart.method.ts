import { invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { systemctl } from 'taskop-shell';

export const systemdRestart = async (ctx: ChangeContext, name: string): Promise<StepResult> =>
	invoke(ctx, systemctl, [{ verb: 'restart', unit: name }]);
