import type { CreateTaskopOptions, FileConfigLoaderName, Taskop } from 'taskop-core/client';

import type { ConsoleOutput } from '../reporters/index.ts';

import type { ChooseHosts } from './prompts/choose-hosts.ts';

/** All the CLI takes from the outside world: `index.ts` gives it the real process, tests give it their own. */
export interface CliEnvironment {
	readonly cwd: string;
	readonly stdout: ConsoleOutput;
	readonly stderr: ConsoleOutput;
	// stdin and stdout are a TTY: questions are asked, otherwise `nonInteractive`
	readonly interactive: boolean;
	// aborted by Ctrl+C
	readonly signal?: AbortSignal;
	// tests run the facade on a fake runtime and fake config loaders
	readonly createTaskop?: (options: CreateTaskopOptions) => Promise<Taskop>;
	// the question for tasks with `hosts: chooseFrom(…)`; clack by default
	readonly chooseHosts?: ChooseHosts;
	readonly now?: () => number;
}

//// Options of commands

export interface CommonOptions {
	readonly config?: string;
	// `node` when not given
	readonly loader?: FileConfigLoaderName;
	readonly verbose?: boolean;
}

export interface ReportOptions {
	readonly slowest?: boolean;
}

export interface SelectionOptions {
	readonly hosts?: readonly string[];
	readonly tags?: readonly string[];
	readonly skipTags?: readonly string[];
	readonly startAt?: string;
	readonly withDeps?: boolean;
}

export interface ModeOptions {
	readonly check?: boolean;
	readonly diff?: boolean;
	readonly step?: boolean;
	readonly failFast?: boolean;
	readonly forceDeferred?: boolean;
	readonly bootstrap?: boolean;
	readonly preflightOnly?: boolean;
	readonly skipPreflight?: boolean;
	readonly timeout?: number;
	// `--var key=value`, repeated: `ctx.mode.vars`
	readonly var?: Readonly<Record<string, string>>;
}
