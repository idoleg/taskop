import type { Command } from 'commander';
import type { Taskop } from 'taskop-core/client';

import type { CliEnvironment, CommonOptions } from '../cli.types.ts';

export interface CommandContext<Args extends readonly unknown[], Options extends CommonOptions> {
	readonly environment: CliEnvironment;
	readonly taskop: Taskop;
	readonly args: Args;
	readonly options: Options;
}

export interface CommandDefinition<Args extends readonly unknown[], Options extends CommonOptions> {
	readonly name: string;
	readonly description: string;
	// the arguments and options of the command, besides the common ones
	readonly configure: (command: Command) => Command;
	// print how long the command took; `run` and `exec` have the time in their own report
	readonly reportDuration?: boolean;
	// gets an open session of the facade, resolves with the exit code
	readonly run: (context: CommandContext<Args, Options>) => Promise<number>;
}

export interface CliCommand {
	readonly name: string;
	readonly description: string;
	readonly configure: (command: Command) => Command;
	readonly reportDuration: boolean;
	readonly run: (context: CommandContext<readonly unknown[], CommonOptions>) => Promise<number>;
}

/**
 * Declares a command of the CLI in one place: its arguments, options and what it does.
 * commander doesn't infer the types of parsed values, so `Args` and `Options` are given explicitly.
 *
 * @example
 * export const factsCommand = defineCommand<[], FactsCommandOptions>({
 * 	name: 'facts',
 * 	description: cliText('cli.help.command', { command: 'facts' }),
 * 	configure: (command) => command.addOption(hostsOption()),
 * 	run: async ({ taskop, environment, options }) => ExitCode.Success,
 * });
 */
export const defineCommand = <Args extends readonly unknown[], Options extends CommonOptions>(
	definition: CommandDefinition<Args, Options>,
): CliCommand => ({
	name: definition.name,
	description: definition.description,
	configure: definition.configure,
	reportDuration: definition.reportDuration ?? false,
	run: async ({ args, options, ...context }) => definition.run({ ...context, args: args as Args, options: options as Options }),
});
