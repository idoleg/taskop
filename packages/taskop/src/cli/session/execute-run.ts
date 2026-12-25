import path from 'node:path';

import { nonInteractive, PlanError } from 'taskop-core/client';
import type { Interaction, RunHandle, RunMode, RunResult, Taskop, TaskopRunOptions } from 'taskop-core/client';

import { cliText, renderError } from '../../messages/index.ts';
import { createConsoleReporter, createLogFileReporter } from '../../reporters/index.ts';

import type { LogFileReporter, Reporter } from '../../reporters/index.ts';
import { ExitCode } from '../cli.constants.ts';
import type { CliEnvironment } from '../cli.types.ts';
import { clackInteraction } from '../prompts/clack-interaction.ts';

export interface RunExecution {
	// `taskop.run` or `taskop.exec` with everything but the options of the run
	readonly start: (options: TaskopRunOptions) => Promise<RunHandle>;
	readonly mode: Partial<RunMode>;
	readonly yes: boolean;
	readonly verbose: boolean;
	readonly slowest: boolean;
}

////

const createInteraction = (environment: CliEnvironment, yes: boolean, abort: () => void): Interaction => {
	if (!environment.interactive) {
		return nonInteractive({ yes });
	}

	const interaction = clackInteraction({ onCancel: abort });

	// `--yes` answers every confirmation in a terminal too: the run goes to the end without questions
	return yes ? { ...interaction, confirm: async () => Promise.resolve(true) } : interaction;
};

// The log is optional: a run is not refused because its log can't be written.
const createLogReporter = (taskop: Taskop, environment: CliEnvironment): LogFileReporter | undefined => {
	try {
		return createLogFileReporter(taskop, { directory: path.resolve(taskop.paths.configDirectory, taskop.defaults.logDirectory) });
	} catch (error) {
		environment.stderr.write(`${cliText('cli.session.log-failed', { detail: renderError(error) })}\n`);

		return undefined;
	}
};

/** Picks the exit code for a finished run: an abort comes first, then a failed preflight or host. */
export const exitCodeFor = (result: RunResult): number => {
	if (result.aborted) {
		return ExitCode.Interrupted;
	}

	const hostFailed = result.hosts.some((host) => host.status === 'failed');

	if (result.preflightFailed || hostFailed) {
		return ExitCode.Failure;
	}

	return ExitCode.Success;
};

// A rejected run has already shown its errors by the event.
const waitForExitCode = async (run: RunHandle): Promise<number> => {
	try {
		return exitCodeFor(await run.getResult());
	} catch (error) {
		if (error instanceof PlanError) {
			return ExitCode.Usage;
		}

		throw error;
	}
};

////

/**
 * Executes a run for a command: connects the console and log reporters, waits for the result and prints the path of the log.
 * Ctrl+C and a cancelled question both abort the run. Resolves with the exit code.
 */
export const executeRun = async (environment: CliEnvironment, taskop: Taskop, execution: RunExecution): Promise<number> => {
	// of this run: a cancelled question aborts it, not the signal of the process
	const controller = new AbortController();
	const signals = environment.signal ? [environment.signal, controller.signal] : [controller.signal];
	const logReporter = createLogReporter(taskop, environment);
	let run: RunHandle | undefined;
	let consoleReporter: Reporter | undefined;
	let exitCode: number = ExitCode.Failure;

	try {
		run = await execution.start({
			mode: execution.mode,
			interaction: createInteraction(environment, execution.yes, () => controller.abort()),
			signal: AbortSignal.any(signals),
		});
		consoleReporter = createConsoleReporter(
			run,
			{
				output: environment.stdout,
				errorOutput: environment.stderr,
				verbose: execution.verbose,
				slowest: execution.slowest,
				slowThresholdMs: taskop.defaults.slowThresholdMs,
			},
		);
		exitCode = await waitForExitCode(run);

		return exitCode;
	} finally {
		consoleReporter?.dispose();
		logReporter?.dispose();

		const logPath = run === undefined ? undefined : logReporter?.filePathOf(run.runId);

		if (logPath !== undefined && exitCode !== ExitCode.Usage) {
			environment.stdout.write(`${cliText('cli.session.log-path', { path: path.relative(environment.cwd, logPath) })}\n`);
		}
	}
};
