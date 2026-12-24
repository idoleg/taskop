import { TaskopError } from 'taskop-shell/errors';

import type { CoreThrownErrorDetails } from '../../shared/index.ts';

export type RegularConnectionCode
	= 'core.connection.regular-host-key' | 'core.connection.regular-rejected' | 'core.connection.regular-timeout';

/** The regular connection after `--bootstrap` did not answer in time, rejected the key, or ssh refused the host key. */
export class RegularConnectionError<Code extends RegularConnectionCode = RegularConnectionCode>
	extends TaskopError<Code, CoreThrownErrorDetails[Code]> {
	public constructor(code: Code, details: CoreThrownErrorDetails[Code]) {
		super(code, details);
	}
}
