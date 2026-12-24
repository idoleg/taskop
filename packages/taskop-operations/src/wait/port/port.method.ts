import { invoke } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { tcpConnect } from 'taskop-shell';

import { waitFor } from '../wait.steps.ts';

import type { WaitPortOptions } from './port.types.ts';

export const waitPort = async (ctx: ChangeContext, { port, host = '127.0.0.1', ...options }: WaitPortOptions): Promise<StepResult> =>
	waitFor(ctx, `wait port ${host}:${port}`, async () => invoke(ctx, tcpConnect, { host, port }, { quiet: true }), options);
