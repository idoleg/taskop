import { invoke } from 'taskop-core';
import type { HostContext } from 'taskop-core';
import { systemctlFailed } from 'taskop-shell';

import { Quietly } from '../probe.steps.ts';

export const probeFailedUnits = async (ctx: HostContext): Promise<string[]> => invoke(ctx, systemctlFailed, undefined, Quietly);
