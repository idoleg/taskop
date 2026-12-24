import { TaskopError } from 'taskop-shell/errors';

import type { OperationsErrorDetails } from '../shared/index.ts';

type WaitTimeoutDetails = OperationsErrorDetails['operations.wait.timeout'];

/** `wait.until` ran out of attempts: a class of its own, so a task can catch it and say what did not come up. */
export class WaitTimeoutError extends TaskopError<'operations.wait.timeout', WaitTimeoutDetails> {
	public constructor(description: string | undefined, attempts: number) {
		super('operations.wait.timeout', { description, attempts });
	}
}
