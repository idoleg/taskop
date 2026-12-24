import type { TaskopText } from 'taskop-shell/errors';

import { CliError } from '../../messages/index.ts';

/** A question cancelled with Ctrl+C or Esc: the run is aborted, the error says which question it was. */
export class InteractionCancelledError extends CliError<'cli.prompt.cancelled'> {
	public constructor(message: TaskopText) {
		super('cli.prompt.cancelled', { message });
	}
}
