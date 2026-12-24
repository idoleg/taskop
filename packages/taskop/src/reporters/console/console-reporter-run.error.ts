import { CliError } from '../../messages/index.ts';

/** An event of another run came to a console reporter: it shows one run, a reporter is created per run. */
export class ConsoleReporterRunError extends CliError<'cli.reporter.other-run'> {
	public constructor(shownRunId: string, otherRunId: string) {
		super('cli.reporter.other-run', { shownRunId, otherRunId });
	}
}
