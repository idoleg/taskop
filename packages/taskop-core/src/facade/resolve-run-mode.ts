import type { ConfigDefaults } from '../config/index.ts';
import type { RunMode } from '../context/index.ts';

// What the caller doesn't set is off. `_defaults` stays in the signature for `parallel` (disabled until implemented).
export const resolveRunMode = (mode: Partial<RunMode> = {}, _defaults: Readonly<ConfigDefaults>): RunMode => ({
	check: mode.check ?? false,
	diff: mode.diff ?? false,
	step: mode.step ?? false,
	// parallel hosts: disabled until implemented
	// `parallel` comes from the config
	// parallel: mode.parallel ?? defaults.parallel,
	failFast: mode.failFast ?? false,
	forceDeferred: mode.forceDeferred ?? false,
	bootstrap: mode.bootstrap ?? false,
	timeoutMs: mode.timeoutMs,
	vars: mode.vars ?? {},
	preflightOnly: mode.preflightOnly ?? false,
	skipPreflight: mode.skipPreflight ?? false,
});
