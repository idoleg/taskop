import type { InspectedVars } from 'taskop-core/client';

import { cliText } from '../../../messages/index.ts';
import { formatVarsHost } from '../../../views/index.ts';

import { stdoutView, writeErrors } from '../../cli-output.ts';
import { ExitCode } from '../../cli.constants.ts';
import { withQueryOutput } from '../../query-output.ts';
import { toRunMode } from '../../session/run-mode.ts';
import { toSelection } from '../../session/to-selection.ts';

import type { CommonOptions, ModeOptions, SelectionOptions } from '../../cli.types.ts';
import { defineCommand } from '../define-command.ts';
import { hostsOption, varOption } from '../shared-options.ts';

export interface VarsCommandOptions extends CommonOptions, Pick<SelectionOptions, 'hosts'>, Pick<ModeOptions, 'var'> {}

const hasFailures = (inspected: InspectedVars): boolean =>
	inspected.errors.length > 0
	|| inspected.hosts.some((host) => host.errors.length > 0 || host.tasks.some((task) => task.errors.length > 0));

/** `taskop vars`: prints the resolved vars of hosts and of the selected tasks, without connecting. */
export const varsCommand = defineCommand<[selectors: readonly string[]], VarsCommandOptions>({
	name: 'vars',
	description: cliText('cli.help.command', { command: 'vars' }),
	reportDuration: true,
	configure: (command) =>
		command
			.argument('[selector...]', cliText('cli.help.argument', { argument: 'vars-selectors' }))
			.addOption(hostsOption('vars-hosts'))
			.addOption(varOption('vars-var')),
	run: async ({
		environment,
		taskop,
		args: [selectors],
		options,
	}) => {
		const view = stdoutView(environment);

		// the same colors as with every host at once
		view.theme.registerHosts((await taskop.hosts()).map((host) => host.name));

		const inspected = await withQueryOutput(
			environment,
			view,
			cliText('cli.query.phase', { phase: 'vars' }),
			async ({ writeBlock }) => taskop.vars(
				toSelection(selectors, options),
				toRunMode(options),
				{ onHost: (host) => writeBlock(formatVarsHost(host, view)) },
			),
		);
		const errors = [...inspected.planErrors, ...inspected.errors];

		if (errors.length > 0) {
			writeErrors(environment, errors);
		}

		if (inspected.planErrors.length > 0) {
			return ExitCode.Usage;
		}

		return hasFailures(inspected) ? ExitCode.Failure : ExitCode.Success;
	},
});
