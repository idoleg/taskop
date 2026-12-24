import { defineOperation } from 'taskop-core';

import { dockerComposeConfig } from './compose-config/compose-config.method.ts';
import { dockerComposePlan } from './compose-plan/compose-plan.method.ts';
import { dockerCompose } from './compose/compose.method.ts';
import type { DockerApi } from './docker.types.ts';
import { dockerExec } from './exec/exec.method.ts';
import { dockerInspect } from './inspect/inspect.method.ts';
import { dockerLogin } from './login/login.method.ts';
import { dockerPs } from './ps/ps.method.ts';
import { dockerPublishedPorts } from './published-ports/published-ports.method.ts';
import { dockerRestart } from './restart/restart.method.ts';
import { dockerRun } from './run/run.method.ts';

/** Docker and compose on the host: projects, one-off containers, registries and the state of containers. */
export const docker = defineOperation((ctx): DockerApi => ({
	compose: async (options) => dockerCompose(ctx, options),
	composePlan: async (options) => dockerComposePlan(ctx, options),
	ps: async (options) => dockerPs(ctx, options),
	publishedPorts: async (options) => dockerPublishedPorts(ctx, options),
	inspect: async (names, options) => dockerInspect(ctx, names, options),
	restart: async (options) => dockerRestart(ctx, options),
	composeConfig: async (options) => dockerComposeConfig(ctx, options),
	run: async (options) => dockerRun(ctx, options),
	exec: async (options) => dockerExec(ctx, options),
	login: async (options) => dockerLogin(ctx, options),
}));
