import { invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { dockerComposeRestart } from 'taskop-shell';

import type { ComposeRestartOptions } from './restart.types.ts';

export const dockerRestart = async (ctx: ChangeContext, options: ComposeRestartOptions): Promise<StepResult> =>
	invoke(ctx, dockerComposeRestart, options);
