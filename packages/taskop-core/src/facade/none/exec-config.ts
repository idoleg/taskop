import { raw } from 'taskop-shell';

import { defineTask, withSingleTask } from '../../config/index.ts';
import { remote } from '../../primitives/index.ts';

import type { ValidatedConfig } from '../../config/index.ts';

const ExecModuleName = 'exec';
const ExecTaskName = 'command';

export const ExecTaskId = `${ExecModuleName}:${ExecTaskName}`;

// The command runs as the only task of the config; `exec` is a run, so the preflight checks of the config stay.
// The command is written by the user, hence `raw`.
export const createExecConfig = (config: ValidatedConfig, command: string): ValidatedConfig => withSingleTask(config, {
	moduleName: ExecModuleName,
	preflight: true,
	task: defineTask({
		name: ExecTaskName,
		description: command,
		run: async (ctx) => {
			await remote(ctx)`${raw(command)}`;
		},
	}),
});
