import { invoke } from 'taskop-core';
import type { HostContext } from 'taskop-core';
import { ss } from 'taskop-shell';

import { Quietly } from '../probe.steps.ts';

import type { ListeningPort } from './ports.types.ts';

export const probePorts = async (ctx: HostContext): Promise<ListeningPort[]> => invoke(ctx, ss, undefined, Quietly);
