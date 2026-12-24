import { invoke, local, localPath, remote, runMemo } from 'taskop-core';
import type { ChangeContext, CommandOptions, ExecResult } from 'taskop-core';
import { dockerInfo, dockerRun as dockerRunCommand } from 'taskop-shell';

import { OperationError } from '../../shared/index.ts';

import { dockerRunArgs, secretEnvInput } from '../docker.utils.ts';

import type { DockerRunContainer, DockerRunOptions } from './run.types.ts';

const LocalDockerChecked = Symbol('local docker checked');

// once per run: without it the first `docker run` fails with a long error about the socket
const ensureLocalDocker = async (ctx: ChangeContext): Promise<void> =>
	runMemo(ctx)
		.getOrSet(LocalDockerChecked, async () => {
			if (await invoke(ctx, dockerInfo, undefined, { where: 'local', quiet: true }) === null) {
				throw new OperationError('operations.docker.local-not-running', {});
			}
		});

// `remote` and `local`, not `invoke`: the caller decides whether the command only reads, and gets its whole `ExecResult`
export const dockerRun = async (ctx: ChangeContext, options: DockerRunOptions): Promise<ExecResult> => {
	const { local: isLocal = false, image, command, volumes = [], env, secretEnv = {}, input, ...commandOptions } = options;
	const container: DockerRunContainer = {
		image,
		command,
		env,
		secretEnv,
		interactive: input !== undefined,
		// docker mounts only absolute paths
		volumes: isLocal ? volumes.map((volume) => ({ ...volume, source: localPath(ctx, volume.source) })) : volumes,
	};
	const runCommand = dockerRunCommand.build(dockerRunArgs(container));
	const execOptions: CommandOptions = { ...commandOptions, name: dockerRunCommand.name, input: secretEnvInput(secretEnv, input) };

	if (!isLocal) {
		return remote(ctx, execOptions)`${runCommand}`;
	}

	await ensureLocalDocker(ctx);

	return local(ctx, execOptions)`${runCommand}`;
};
