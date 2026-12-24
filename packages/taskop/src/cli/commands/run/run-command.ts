import { Option } from 'commander';
import { resolveRunMode } from 'taskop-core/client';
import type { Plan, RunMode, Selection, Taskop } from 'taskop-core/client';

import { cliText } from '../../../messages/index.ts';
import { SymbolsLegend } from '../../../views/index.ts';

import { ExitCode } from '../../cli.constants.ts';
import { chooseHosts } from '../../prompts/choose-hosts.ts';
import { executeRun } from '../../session/execute-run.ts';
import { toRunMode } from '../../session/run-mode.ts';
import { selectionToCommandLine } from '../../session/selection-to-args.ts';
import { toSelection } from '../../session/to-selection.ts';

import type { CliEnvironment } from '../../cli.types.ts';
import { defineCommand } from '../define-command.ts';
import { parseList } from '../option-parsers.ts';
import {
	bootstrapOption,
	failFastOption,
	hostsOption,
	optionHelp,
	slowestOption,
	timeoutOption,
	varOption,
} from '../shared-options.ts';

import type { RunCommandOptions } from './run-command.types.ts';

// Tasks with `hosts: chooseFrom(…)`: asked in a terminal, then planned again as if `--hosts` was given.
// `undefined` — the question was cancelled. Without a terminal the plan keeps its error.
const resolveHostChoice = async (
	environment: CliEnvironment,
	taskop: Taskop,
	selection: Selection,
	mode: Partial<RunMode>,
): Promise<Plan | undefined> => {
	const plan = await taskop.plan(selection, mode);

	if (!plan.hostChoice || !environment.interactive) {
		return plan;
	}

	const hosts = await (environment.chooseHosts ?? chooseHosts)(plan.hostChoice);

	if (hosts === undefined) {
		return undefined;
	}

	const chosen: Selection = { ...selection, hosts };

	const commandLine = selectionToCommandLine(chosen, resolveRunMode(mode, taskop.defaults));

	environment.stdout.write(`${cliText('cli.session.without-question', { commandLine })}\n\n`);

	return taskop.plan(chosen, mode);
};

/** `taskop run`: plans the selection, asks for hosts if the plan needs them and executes the run. */
export const runCommand = defineCommand<[selectors: readonly string[]], RunCommandOptions>({
	name: 'run',
	description: cliText('cli.help.command', { command: 'run' }),
	configure: (command) =>
		command
			.argument('<selector...>', cliText('cli.help.argument', { argument: 'run-selectors' }))
			.addOption(hostsOption())
			.option('--tags <tags>', optionHelp('tags'), parseList)
			.option('--skip-tags <tags>', optionHelp('skip-tags'), parseList)
			.option('--start-at <task>', optionHelp('start-at'))
			.option('--with-deps', optionHelp('with-deps'))
			.option('--check', optionHelp('check'))
			.option('--diff', optionHelp('diff'))
			.option('--step', optionHelp('step'))
			.option('--yes', optionHelp('yes'))
			.addOption(failFastOption())
			.option('--force-deferred', optionHelp('force-deferred'))
			.addOption(bootstrapOption())
			.option('--preflight-only', optionHelp('preflight-only'))
			.addOption(new Option('--skip-preflight', optionHelp('skip-preflight'))
				.conflicts('preflightOnly'))
			.addOption(timeoutOption('run-timeout'))
			.addOption(varOption('run-var'))
			.addOption(slowestOption())
			.addHelpText('after', SymbolsLegend),
	run: async ({
		environment,
		taskop,
		args: [selectors],
		options,
	}) => {
		const mode = toRunMode(options);
		const plan = await resolveHostChoice(environment, taskop, toSelection(selectors, options), mode);

		if (!plan) {
			return ExitCode.Interrupted;
		}

		return executeRun(
			environment,
			taskop,
			{
				start: async (runOptions) => taskop.run(plan, runOptions),
				mode,
				yes: options.yes ?? false,
				verbose: options.verbose ?? false,
				slowest: options.slowest ?? false,
			},
		);
	},
});
