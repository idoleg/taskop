import { ensure, invoke, maskSecret } from 'taskop-core';
import type { ChangeContext, StepResult } from 'taskop-core';
import { dockerLogin as dockerLoginCommand, dockerLoginCheck } from 'taskop-shell';

import type { DockerLoginOptions } from './login.types.ts';
import { loginAuth, loginInput } from './login.utils.ts';

export const dockerLogin = async (ctx: ChangeContext, { registry, username, password }: DockerLoginOptions): Promise<StepResult> =>
	ensure(ctx, {
		name: `docker login ${registry}`,
		check: async () => invoke(ctx, dockerLoginCheck, registry, {
			quiet: true,
			// the auth is the password in base64: as secret as the password itself
			input: maskSecret(ctx, loginAuth(username, password)),
		}),
		apply: async () => {
			await invoke(ctx, dockerLoginCommand, registry, { input: loginInput(username, password) });
		},
	});
