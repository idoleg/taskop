import { cliText } from '../../../messages/index.ts';

import { stdoutView, writeErrors } from '../../cli-output.ts';
import { ExitCode } from '../../cli.constants.ts';
import { withQueryOutput } from '../../query-output.ts';

import type { CommonOptions } from '../../cli.types.ts';
import { defineCommand } from '../define-command.ts';
import { hostsOption } from '../shared-options.ts';

export interface DisconnectCommandOptions extends CommonOptions {
	readonly hosts?: readonly string[];
}

/** `taskop disconnect`: closes the connections `defaults.keepConnections` left open, without connecting to anything. */
export const disconnectCommand = defineCommand<[], DisconnectCommandOptions>({
	name: 'disconnect',
	description: cliText('cli.help.command', { command: 'disconnect' }),
	configure: (command) => command.addOption(hostsOption('disconnect-hosts')),
	run: async ({ environment, taskop, options }) => {
		const { closed, errors } = await withQueryOutput(
			environment,
			stdoutView(environment),
			cliText('cli.query.phase', { phase: 'disconnect' }),
			async () => taskop.disconnect({ hosts: options.hosts }),
		);

		if (errors.length > 0) {
			writeErrors(environment, errors);

			return ExitCode.Usage;
		}

		const text = closed.length > 0 ? cliText('cli.disconnect.closed', { hostNames: closed }) : cliText('cli.disconnect.none');

		environment.stdout.write(`${text}\n`);

		return ExitCode.Success;
	},
});
