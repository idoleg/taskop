import { remote } from 'taskop-core';
import type { ChangeContext, ExecResult } from 'taskop-core';
import { dockerComposeConfig as composeConfig } from 'taskop-shell';

import type { ComposeProject } from '../docker.types.ts';

// `remote`, not `invoke`: the method gives the whole `ExecResult`, as `validate` of `file.tree` expects
export const dockerComposeConfig = async (ctx: ChangeContext, options: ComposeProject): Promise<ExecResult> =>
	remote(ctx, { readOnly: true, name: composeConfig.name })`${composeConfig.build(options)}`;
