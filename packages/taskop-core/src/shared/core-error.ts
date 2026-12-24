import { TaskopError } from 'taskop-shell/errors';

import type { CoreThrownErrorCode, CoreThrownErrorDetails } from './core-codes.types.ts';

/**
 * A coded error of the core that nobody needs to tell from the others by its class: misuse of the API, a value that
 * can't be passed safely. Errors users catch have classes of their own, all of them `TaskopError` too.
 */
export class CoreError<Code extends CoreThrownErrorCode = CoreThrownErrorCode> extends TaskopError<Code, CoreThrownErrorDetails[Code]> {
	public constructor(code: Code, details: CoreThrownErrorDetails[Code], options?: ErrorOptions) {
		super(code, details, options);
	}
}
