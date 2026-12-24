import { formatDuration } from '../format/index.ts';
import { cliText } from '../messages/index.ts';

import { ReportDurationAfterMs } from './cli.constants.ts';
import type { CliEnvironment } from './cli.types.ts';
import { Commands } from './commands/index.ts';
import { parseCli } from './parse-cli.ts';
import { withCliTaskop } from './session/with-cli-taskop.ts';

const printDuration = ({ stdout }: CliEnvironment, durationMs: number): void => {
	if (durationMs > ReportDurationAfterMs) {
		stdout.write(`${cliText('cli.session.duration', { duration: formatDuration(durationMs) })}\n`);
	}
};

/**
 * Runs one invocation of the CLI: parses `argv`, runs the command in a session of the facade and resolves with its exit code.
 * Nothing here touches the process, so tests call it directly; `index.ts` connects it to the real one.
 */
export const runCli = async (argv: readonly string[], environment: CliEnvironment): Promise<number> => {
	const now = environment.now ?? Date.now;
	const startedAt = now();
	const parsed = parseCli(
		argv,
		Commands,
		{
			writeOut: (text) => environment.stdout.write(text),
			writeErr: (text) => environment.stderr.write(text),
			hasColors: environment.stdout.isTTY ?? false,
		},
	);

	if (parsed.kind === 'exit') {
		return parsed.exitCode;
	}

	const { command, args, options } = parsed;
	const exitCode = await withCliTaskop(
		environment,
		options,
		async (taskop) => command.run({ environment, taskop, args, options }),
	);

	if (command.reportDuration) {
		printDuration(environment, now() - startedAt);
	}

	return exitCode;
};
