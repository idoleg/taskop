import { rawShell } from '../../shell/index.ts';

import { defineCommand } from '../define-command.ts';
import { envArguments, withSecretEnv } from '../docker-compose/docker-compose.utils.ts';

import type { DockerRunArgs } from './docker.types.ts';

/** `docker run --rm`: a one-off container; `-i` when it reads stdin, the secrets of `secretEnvNames` included. */
export const dockerRun = defineCommand({
	name: 'docker run',
	readOnly: false,
	build: ({ image, command = [], volumes = [], env = {}, secretEnvNames = [], interactive = false }: DockerRunArgs) => rawShell`${[
		'docker', 'run', '--rm',
		...(interactive || secretEnvNames.length > 0 ? ['-i'] : []),
		...volumes.flatMap(({ source, target, readOnly }) => ['-v', `${source}:${target}${readOnly ? ':ro' : ''}`]),
		...envArguments(env),
		'--',
		image,
		...withSecretEnv(secretEnvNames, command),
	]}`,
});
