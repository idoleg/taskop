import { invoke } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';
import { dockerPublishedPorts as publishedPorts } from 'taskop-shell';

import type { DockerReadOptions } from '../docker.types.ts';

import type { DockerPublishedPort } from './published-ports.types.ts';

export const dockerPublishedPorts = async (ctx: ChangeContext, options: DockerReadOptions = {}): Promise<readonly DockerPublishedPort[]> =>
	invoke(ctx, publishedPorts, undefined, options);
