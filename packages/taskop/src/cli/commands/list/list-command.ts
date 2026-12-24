import { HostFilterError } from 'taskop-core/client';
import type { CoreIssue, Taskop } from 'taskop-core/client';

import { cliText } from '../../../messages/index.ts';
import { formatTaskList } from '../../../views/index.ts';

import { stdoutView, writeErrors } from '../../cli-output.ts';
import { ExitCode } from '../../cli.constants.ts';
import { withQueryOutput } from '../../query-output.ts';

import type { TaskListData } from '../../../views/index.ts';
import type { CommonOptions } from '../../cli.types.ts';
import { defineCommand } from '../define-command.ts';
import { hostsOption, optionHelp } from '../shared-options.ts';

import { readTaskList } from './read-task-list.ts';

export interface ListCommandOptions extends CommonOptions {
	readonly tree?: boolean;
	readonly hosts?: readonly string[];
}

type ReadListResult
	= | { readonly list: TaskListData; readonly connections: readonly string[] }
		| { readonly errors: readonly CoreIssue[] };

// `errors` — unknown hosts in `--hosts`: printed as an argument error once the spinner is gone.
const readList = async (taskop: Taskop, hosts: readonly string[] | undefined): Promise<ReadListResult> => {
	try {
		const list = await readTaskList(taskop, hosts);
		// `ssh -O check` on local sockets only: no connecting and no secrets, so the list stays instant
		const connections = await taskop.connections();

		return { list, connections };
	} catch (error) {
		if (error instanceof HostFilterError) {
			return { errors: error.errors };
		}

		throw error;
	}
};

/** `taskop list`: prints open connections, hosts, groups, tasks and flows of the config. */
export const listCommand = defineCommand<[], ListCommandOptions>({
	name: 'list',
	description: cliText('cli.help.command', { command: 'list' }),
	reportDuration: true,
	configure: (command) =>
		command
			.option('--tree', optionHelp('list-tree'))
			.addOption(hostsOption('list-hosts')),
	run: async ({ environment, taskop, options }) => {
		const view = stdoutView(environment);
		const result = await withQueryOutput(
			environment,
			view,
			cliText('cli.query.phase', { phase: 'list' }),
			async ({ writeBlock }) => {
				const read = await readList(taskop, options.hosts);

				if ('list' in read) {
					writeBlock(formatTaskList(read.list, { tree: options.tree, connections: read.connections }, view));
				}

				return read;
			},
		);

		if ('errors' in result) {
			writeErrors(environment, result.errors);

			return ExitCode.Usage;
		}

		return ExitCode.Success;
	},
});
