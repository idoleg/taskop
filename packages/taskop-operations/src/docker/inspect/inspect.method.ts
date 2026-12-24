import { invoke } from 'taskop-core';
import type { ChangeContext } from 'taskop-core';
import { dockerInspect as dockerInspectCommand } from 'taskop-shell';

import type { DockerReadOptions } from '../docker.types.ts';

import type { DockerContainerState } from './inspect.types.ts';

export const dockerInspect = async (
	ctx: ChangeContext,
	names: readonly string[],
	options: DockerReadOptions = {},
): Promise<readonly DockerContainerState[]> => (names.length === 0 ? [] : invoke(ctx, dockerInspectCommand, names, options));
