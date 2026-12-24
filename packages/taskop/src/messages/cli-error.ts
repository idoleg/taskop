import { TaskopError } from 'taskop-shell/errors';

import type { CliErrorCode, CliErrorDetails } from './cli-codes.types.ts';

/** An error of the CLI itself, coded like those of the libraries: printed by `renderError` from the CLI catalog. */
export class CliError<Code extends CliErrorCode = CliErrorCode> extends TaskopError<Code, CliErrorDetails[Code]> {
	public constructor(code: Code, details: CliErrorDetails[Code], options?: ErrorOptions) {
		super(code, details, options);
	}
}
