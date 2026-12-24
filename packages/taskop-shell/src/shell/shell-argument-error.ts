import { TaskopError } from '../errors/index.ts';
import type { ShellArgumentCode, ShellErrorDetails } from '../errors/index.ts';

/** A command can't be built from its arguments: a value that is not a string or a number, a bad program name or path. */
export class ShellArgumentError<Code extends ShellArgumentCode = ShellArgumentCode> extends TaskopError<Code, ShellErrorDetails[Code]> {
	public constructor(code: Code, details: ShellErrorDetails[Code]) {
		super(code, details);
	}
}
