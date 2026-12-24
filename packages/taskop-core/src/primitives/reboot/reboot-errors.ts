import { TaskopError } from 'taskop-shell/errors';

import type { CoreThrownErrorDetails, Duration } from '../../shared/index.ts';

/** The host did not come back after the reboot in time. */
export class RebootTimeoutError extends TaskopError<'core.reboot.timeout', CoreThrownErrorDetails['core.reboot.timeout']> {
	public constructor(hostName: string, timeout: Duration) {
		super('core.reboot.timeout', { hostName, timeout: String(timeout) });
	}
}

export type RebootBootCode = 'core.reboot.boot-state' | 'core.reboot.boot-timeout';

/** The host came back, but systemd did not finish booting: in time, or it is in another state than running. */
export class RebootBootError<Code extends RebootBootCode = RebootBootCode> extends TaskopError<Code, CoreThrownErrorDetails[Code]> {
	public constructor(code: Code, details: CoreThrownErrorDetails[Code]) {
		super(code, details);
	}
}
