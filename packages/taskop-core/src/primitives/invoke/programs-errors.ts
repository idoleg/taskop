import { TaskopError } from 'taskop-shell/errors';

import type { CoreThrownErrorDetails } from '../../shared/index.ts';

/** Programs a command or an operation needs are not on the host; installing them is up to the config. */
export class MissingProgramsError extends TaskopError<'core.programs.missing', CoreThrownErrorDetails['core.programs.missing']> {
	readonly programs: readonly string[];
	readonly hostName: string;
	readonly by: string;

	public constructor(programs: readonly string[], hostName: string, by: string) {
		super('core.programs.missing', { programs, hostName, by });
		this.programs = programs;
		this.hostName = hostName;
		this.by = by;
	}
}
