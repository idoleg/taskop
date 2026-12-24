import { invoke } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';
import { dockerPs as dockerPsCommand } from 'taskop-shell';

import type { DockerReadOptions } from '../docker.types.ts';

import type { DockerContainer } from './ps.types.ts';

export const dockerPs = async (ctx: ChangeContext, options: DockerReadOptions = {}): Promise<readonly DockerContainer[]> =>
	invoke(ctx, dockerPsCommand, undefined, options);
