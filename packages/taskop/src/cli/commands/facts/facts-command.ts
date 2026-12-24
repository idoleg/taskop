import type { CollectedFromHosts, CollectedHost, HostFacts } from 'taskop-core/client';

import { cliText } from '../../../messages/index.ts';
import { formatFactsHost } from '../../../views/index.ts';

import { stdoutView, writeErrors } from '../../cli-output.ts';
import { ExitCode } from '../../cli.constants.ts';
import { withQueryOutput } from '../../query-output.ts';
import { toRunMode } from '../../session/run-mode.ts';

import type { CommonOptions, ModeOptions } from '../../cli.types.ts';
import { defineCommand } from '../define-command.ts';
import { bootstrapOption, hostsOption } from '../shared-options.ts';

export interface FactsCommandOptions extends CommonOptions, Pick<ModeOptions, 'bootstrap'> {
	readonly hosts?: readonly string[];
}

const exitCodeOf = (collected: CollectedFromHosts<HostFacts>): number => {
	if (collected.aborted) {
		return ExitCode.Interrupted;
	}

	return collected.hosts.some((host) => host.error !== undefined) ? ExitCode.Failure : ExitCode.Success;
};

/**
 * `taskop facts`: connects to the hosts and prints their facts.
 * A query: no plan, no report, no preflight checks of the config and no log file — it reads only.
 */
export const factsCommand = defineCommand<[], FactsCommandOptions>({
	name: 'facts',
	description: cliText('cli.help.command', { command: 'facts' }),
	reportDuration: true,
	configure: (command) =>
		command
			.addOption(hostsOption('facts-hosts'))
			.addOption(bootstrapOption()),
	run: async ({ environment, taskop, options }) => {
		const view = stdoutView(environment);

		// the blocks come in the order the hosts finish: the colors must not depend on it
		view.theme.registerHosts((await taskop.hosts()).map((host) => host.name));

		const collected = await withQueryOutput(
			environment,
			view,
			cliText('cli.query.phase', { phase: 'facts' }),
			async ({ writeBlock }) => {
				const shown = new Set<string>();
				const show = (host: CollectedHost<HostFacts>): void => {
					shown.add(host.hostName);
					writeBlock(formatFactsHost(host, view));
				};
				const result = await taskop.facts(
					{ hosts: options.hosts },
					{
						mode: toRunMode(options),
						signal: environment.signal,
						onHost: show,
					},
				);

				// the hosts the run never finished (Ctrl+C)
				result.hosts
					.filter((host) => !shown.has(host.hostName))
					.forEach(show);

				return result;
			},
		);

		if (collected.planErrors.length > 0) {
			writeErrors(environment, collected.planErrors);

			return ExitCode.Usage;
		}

		return exitCodeOf(collected);
	},
});
