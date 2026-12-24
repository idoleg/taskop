import { cliText } from '../../../messages/index.ts';

import { executeRun } from '../../session/execute-run.ts';
import { toRunMode } from '../../session/run-mode.ts';

import type { CommonOptions, ModeOptions, ReportOptions } from '../../cli.types.ts';
import { defineCommand } from '../define-command.ts';
import { bootstrapOption, failFastOption, requiredHostsOption, slowestOption, timeoutOption } from '../shared-options.ts';

export interface ExecCommandOptions extends CommonOptions, ReportOptions, Pick<ModeOptions, 'bootstrap' | 'failFast' | 'timeout'> {
	readonly hosts: readonly string[];
}

/** `taskop exec`: runs one shell command on the hosts, with the report and the log of `taskop run`. */
export const execCommand = defineCommand<[shellCommand: string], ExecCommandOptions>({
	name: 'exec',
	description: cliText('cli.help.command', { command: 'exec' }),
	configure: (command) =>
		command
			.argument('<command>', cliText('cli.help.argument', { argument: 'exec-command' }))
			.addOption(requiredHostsOption())
			.addOption(failFastOption())
			.addOption(bootstrapOption())
			.addOption(timeoutOption('exec-timeout'))
			.addOption(slowestOption()),
	run: async ({
		environment,
		taskop,
		args: [shellCommand],
		options,
	}) =>
		executeRun(
			environment,
			taskop,
			{
				start: async (runOptions) => taskop.exec({ command: shellCommand, hosts: options.hosts }, runOptions),
				mode: toRunMode(options),
				yes: false,
				verbose: options.verbose ?? false,
				slowest: options.slowest ?? false,
			},
		),
});
