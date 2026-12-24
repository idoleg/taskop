import { TaskopError } from '../errors/index.ts';
import type { OutputFormatCode, ShellErrorDetails } from '../errors/index.ts';

/**
 * The output of a command is not what its parser expects, usually because the format changed on the host.
 * The details never quote the output: it may hold secrets.
 */
export class OutputFormatError<Code extends OutputFormatCode = OutputFormatCode> extends TaskopError<Code, ShellErrorDetails[Code]> {
	public constructor(code: Code, details: ShellErrorDetails[Code]) {
		super(code, details);
	}
}
