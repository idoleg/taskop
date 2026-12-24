import type { ValidatedFlow, ValidatedTask } from '../config.types.ts';
import type { Config, ConfigDefaults, Flow, Module, PreflightCheck, Task } from '../define/index.ts';
import type { HostRegistry } from '../select/index.ts';

// One task object in several modules gets an entry in each: the rule of task ownership reports it.
export interface TaskEntry {
	readonly id: string;
	readonly module: Module;
	readonly task: Task;
}

export type TaskEntries = ReadonlyMap<Task, readonly TaskEntry[]>;

// A check of `preflight` of the config (`moduleName` undefined) or of a module.
export interface PreflightEntry {
	readonly check: PreflightCheck;
	readonly moduleName: string | undefined;
}

// One check in several lists is one check of the plan, on the hosts of all of them.
export interface PreflightCheckLists {
	readonly check: PreflightCheck;
	// the lists it is in: a module name, `undefined` — `preflight` of the config
	readonly moduleNames: readonly (string | undefined)[];
}

export interface FlowEntry {
	readonly flow: Flow;
	readonly validated: ValidatedFlow;
}

/** The config as the rules and the result see it: everything resolved once, nothing checked yet. */
export interface NormalizedConfig {
	readonly config: Config;
	// with the root module of `defineConfig({ tasks })` first
	readonly modules: readonly Module[];
	// what a flow may list: the modules of the config, without the root one
	readonly flowModules: readonly Module[];
	readonly registry: HostRegistry;
	readonly entries: readonly TaskEntry[];
	readonly entriesByTask: TaskEntries;
	readonly tasks: readonly ValidatedTask[];
	readonly flows: readonly FlowEntry[];
	readonly preflight: readonly PreflightEntry[];
	readonly preflightChecks: readonly PreflightCheckLists[];
	readonly defaults: ConfigDefaults;
}
