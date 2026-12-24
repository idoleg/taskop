import { remote } from 'taskop-core';
import type { ChangeContext, ExecResult } from 'taskop-core';
import { dockerComposeExec } from 'taskop-shell';

import { composeExecArgs, secretEnvInput } from '../docker.utils.ts';

import type { ComposeExecOptions } from './exec.types.ts';

// `remote`, not `invoke`: the caller decides whether the command only reads, and gets its whole `ExecResult`
export const dockerExec = async (ctx: ChangeContext, options: ComposeExecOptions): Promise<ExecResult> => {
	const { projectDirectory, files, envFiles, service, command, user, env, secretEnv = {}, input, ...commandOptions } = options;
	const args = composeExecArgs({ projectDirectory, files, envFiles, service, command, user, env, secretEnv });

	return remote(ctx, {
		...commandOptions,
		name: dockerComposeExec.name,
		input: secretEnvInput(secretEnv, input),
	})`${dockerComposeExec.build(args)}`;
};
