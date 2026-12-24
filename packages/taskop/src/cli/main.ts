import { renderError } from '../messages/index.ts';

import { ExitCode } from './cli.constants.ts';
import type { CliEnvironment } from './cli.types.ts';
import { exitIfHanging, exitProcess, stdioResources } from './exit-cli.ts';
import { runCli } from './run-cli.ts';
import { listenForInterrupts } from './signals.ts';

export interface MainOptions {
	readonly argv: readonly string[];
	// `process.cwd()` by default
	readonly cwd?: string;
	// tests run the whole process on a fake runtime
	readonly createTaskop?: CliEnvironment['createTaskop'];
}

// the stack starts with the message (of a coded error only its code, of another one maybe several lines): frames only
const formatCrash = (error: unknown): string => {
	if (!(error instanceof Error)) {
		return String(error);
	}

	const stackLines = (error.stack ?? '').split('\n');
	const firstFrame = stackLines.findIndex((line) => /^\s+at /.test(line));
	const frames = firstFrame === -1 ? [] : stackLines.slice(firstFrame);

	return [`${error.name}: ${renderError(error)}`, ...frames].join('\n');
};

// The signal handlers are gone when this resolves: `exitIfHanging` would count them as a resource left.
const runWithSignals = async ({ argv, cwd = process.cwd(), createTaskop }: MainOptions): Promise<number> => {
	const controller = new AbortController();
	const stopListening = listenForInterrupts({
		abort: () => controller.abort(),
		write: (text) => process.stderr.write(text),
	});

	try {
		return await runCli(
			argv,
			{
				cwd,
				stdout: process.stdout,
				stderr: process.stderr,
				interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
				signal: controller.signal,
				createTaskop,
			},
		);
	} catch (error) {
		process.stderr.write(`${formatCrash(error)}\n`);

		return ExitCode.Failure;
	} finally {
		stopListening();
	}
};

/**
 * The whole `taskop` process: Ctrl+C, `runCli`, then `process.exitCode`, or `process.exit` with the same code when
 * something left by user code still holds the process. Work abandoned by tasks is a warning of the run (the facade).
 */
export const main = async (options: MainOptions): Promise<void> => {
	const exitCode = await runWithSignals(options);

	process.exitCode = exitCode;

	await exitIfHanging(
		exitCode,
		{
			stderr: process.stderr,
			ownResources: stdioResources([process.stdin, process.stdout, process.stderr]),
			getActiveResourcesInfo: () => process.getActiveResourcesInfo(),
			exit: async (code) => exitProcess(code, [process.stdout, process.stderr]),
		},
	);
};
