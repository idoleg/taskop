import type { HostResult, HostState, RunResult, RunState } from '../../run-model/index.ts';

import type { Outcome } from './run-session.ts';

const NotExecutedStatuses = new Set(['requested', 'pending', 'running', 'skipped']);

const toHostResult = (host: HostState, outcome: Outcome | undefined): HostResult => ({
	name: host.name,
	status: outcome?.status ?? 'skipped',
	counters: host.counters,
	durationMs: host.durationMs ?? 0,
	deferred: {
		requested: host.deferred.map((action) => action.name),
		executed: host.deferred.filter((action) => !NotExecutedStatuses.has(action.status)).map((action) => action.name),
	},
	error: outcome?.error ?? host.error,
});

// Counters, durations and the slowest steps come from the same reducer the frontends use, so they always agree.
export const buildRunResult = (
	state: RunState,
	outcomes: ReadonlyMap<string, Outcome>,
	{ aborted, preflightFailed, durationMs }: Pick<RunResult, 'aborted' | 'durationMs' | 'preflightFailed'>,
): RunResult => ({
	hosts: state.hosts.map((host) => toHostResult(host, outcomes.get(host.name))),
	aborted,
	preflightFailed,
	durationMs,
	slowestSteps: state.slowestSteps,
});
