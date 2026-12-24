import { TaskopError } from 'taskop-shell/errors';

import type { OperationsErrorCode, OperationsErrorDetails } from './operations-codes.types.ts';

/**
 * A coded error of an operation that nobody needs to tell from the others by its class: invalid options, a host
 * that can't do what was asked. An error users catch gets a class of its own (`WaitTimeoutError`), an `TaskopError` too.
 */
export class OperationError<Code extends OperationsErrorCode = OperationsErrorCode>
	extends TaskopError<Code, OperationsErrorDetails[Code]> {
	public constructor(code: Code, details: OperationsErrorDetails[Code], options?: ErrorOptions) {
		super(code, details, options);
	}
}
