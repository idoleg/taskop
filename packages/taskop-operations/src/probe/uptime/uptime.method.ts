import { invoke } from 'taskop-core';
import type { HostContext } from 'taskop-core';
import { procUptime } from 'taskop-shell';

import { Quietly } from '../probe.steps.ts';

import type { UptimeState } from './uptime.types.ts';

export const probeUptime = async (ctx: HostContext): Promise<UptimeState> => invoke(ctx, procUptime, undefined, Quietly);
