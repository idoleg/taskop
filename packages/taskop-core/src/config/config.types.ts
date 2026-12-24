import type { VarsContext } from '../context/index.ts';

import type { ConfigDefaults, Host, Module, PreflightCheck, Task, VarsDefinition } from './define/index.ts';

export interface ValidatedGroup {
	readonly name: string;
	readonly hostNames: readonly string[];
}

export interface ValidatedTask {
	readonly id: string;
	readonly moduleName: string;
	readonly task: Task;
	// `undefined` — the task has no hosts, they are chosen with `--hosts` at run time
	readonly hostNames: readonly string[] | undefined;
	// `chooseFrom(…)`: without `--hosts` the hosts are chosen out of `hostNames`, not taken all
	readonly chooseHosts: boolean;
	readonly dependsOn: readonly string[];
}

export interface ValidatedModule {
	readonly module: Module;
	readonly taskIds: readonly string[];
}

export interface ValidatedFlow {
	readonly name: string;
	readonly description?: string;
	readonly hostNames: readonly string[];
	// modules expanded into their tasks; a task may repeat
	readonly taskIds: readonly string[];
}

export interface ValidatedPreflightCheck {
	readonly check: PreflightCheck;
	// `undefined` — every host of the plan
	readonly hostNames: readonly string[] | undefined;
	// of `preflight` of these modules: only where the plan runs their tasks; `undefined` — of the config, everywhere
	readonly moduleNames: readonly string[] | undefined;
}

export interface ValidatedConfig {
	readonly hosts: readonly Host[];
	readonly groups: readonly ValidatedGroup[];
	readonly modules: readonly ValidatedModule[];
	readonly tasks: readonly ValidatedTask[];
	readonly flows: readonly ValidatedFlow[];
	readonly preflight: readonly ValidatedPreflightCheck[];
	readonly vars?: VarsDefinition<VarsContext>;
	readonly defaults: Readonly<ConfigDefaults>;
}
