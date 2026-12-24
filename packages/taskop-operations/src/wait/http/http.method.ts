import { invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { curlHttpStatus } from 'taskop-shell';

import { waitFor } from '../wait.steps.ts';

import type { WaitHttpOptions } from './http.types.ts';

// `curlHttpStatus` needs curl: without it the first probe fails, instead of a misleading timeout of «no answer yet»
export const waitHttp = async (ctx: ChangeContext, { url, status = 200, ...options }: WaitHttpOptions): Promise<StepResult> =>
	waitFor(ctx, `wait http ${url} → ${status}`, async () => await invoke(ctx, curlHttpStatus, url, { quiet: true }) === status, options);
