import type { RunMode } from 'taskop-core/client';

import type { ModeOptions } from '../cli.types.ts';

/** The run mode as far as the flags say; the rest comes from the facade (`resolveRunMode`). */
export const toRunMode = (options: ModeOptions): Partial<RunMode> => ({
	check: options.check,
	diff: options.diff,
	step: options.step,
	failFast: options.failFast,
	forceDeferred: options.forceDeferred,
	bootstrap: options.bootstrap,
	timeoutMs: options.timeout,
	vars: options.var,
	preflightOnly: options.preflightOnly,
	skipPreflight: options.skipPreflight,
});
