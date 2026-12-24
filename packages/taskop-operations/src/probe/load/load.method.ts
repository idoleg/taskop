import { invoke } from 'taskop-core';
import type { HostContext } from 'taskop-core';
import { procLoad } from 'taskop-shell';

import { Quietly } from '../probe.steps.ts';

import type { LoadState } from './load.types.ts';

export const probeLoad = async (ctx: HostContext): Promise<LoadState> => invoke(ctx, procLoad, undefined, Quietly);
