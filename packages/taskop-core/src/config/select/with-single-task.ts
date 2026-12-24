import type { ValidatedConfig } from '../config.types.ts';
import { defineModule } from '../define/index.ts';
import type { Task } from '../define/index.ts';

export interface SingleTaskOptions {
	readonly moduleName: string;
	readonly task: Task;
	// `false` — the preflight checks of the config don't run: a query doesn't need them
	readonly preflight: boolean;
}

// The config of a command of the CLI (`taskop exec`, a query to hosts): the only task, without hosts of its own, so `--hosts`
// chooses them; hosts, groups and vars stay as they are, so connections and secrets work exactly as in `taskop run`.
export const withSingleTask = (config: ValidatedConfig, { moduleName, task, preflight }: SingleTaskOptions): ValidatedConfig => {
	const id = `${moduleName}:${task.name}`;

	return {
		...config,
		modules: [{ module: defineModule({ name: moduleName, tasks: [task] }), taskIds: [id] }],
		tasks: [{ id, moduleName, task, hostNames: undefined, chooseHosts: false, dependsOn: [] }],
		flows: [],
		preflight: preflight ? config.preflight : [],
	};
};
