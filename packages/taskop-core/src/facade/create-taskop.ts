import { TaskopUnsupportedError } from './taskop-errors.ts';
import type { CreateTaskopOptions, Taskop } from './taskop.types.ts';

// Loads the config and keeps it for the session; every frontend goes through it (CLI, TUI, integrations).
// The implementation is imported on demand: with a worker the thread of the client never loads the runner and the transports.
export const createTaskop = async (options: CreateTaskopOptions): Promise<Taskop> => {
	if (options.isolation !== 'worker') {
		const { createLocalTaskop } = await import('./none/index.ts');

		return createLocalTaskop(options);
	}

	// the types already forbid it; a caller from JavaScript gets the same answer
	if ((options.source.loader as string) === 'memory') {
		throw new TaskopUnsupportedError('core.facade.memory-in-worker');
	}

	throw new TaskopUnsupportedError('core.facade.worker-unsupported');
};
