import { createHostState, createRunState } from './create-run-state.ts';
import type { RunEventHandlers } from './run-event-handlers.types.ts';
import { replaceOrAppend } from './update-run-state.ts';

type RunHandlers = Pick<
	RunEventHandlers,
	| 'config.loaded'
	| 'interaction.requested'
	| 'interaction.resolved'
	| 'preflight.finished'
	| 'preflight.started'
	| 'run.created'
	| 'run.finished'
	| 'run.rejected'
	| 'run.started'
>;

export const runHandlers: RunHandlers = {
	'run.created': (_, event) => ({ ...createRunState(), runId: event.runId }),
	// for the log: the state of a run doesn't depend on how its config was loaded
	'config.loaded': (state) => state,
	'run.rejected': (state, event) => ({ ...state, phase: 'rejected', rejection: { errors: event.errors, warnings: event.warnings } }),
	'run.started': (_, event) => ({
		...createRunState(),
		runId: event.runId,
		phase: 'running',
		plan: event.plan,
		mode: event.mode,
		startedAt: event.timestamp,
		hosts: event.plan.hosts.map((host) => createHostState(host.name, host.taskIds)),
	}),

	'preflight.started': (state, event) => ({
		...state,
		preflight: [...state.preflight, { checkName: event.checkName, hostName: event.hostName, status: 'running' }],
	}),

	'preflight.finished': (state, event) => {
		const check = state.preflight.find((item) => item.checkName === event.checkName && item.hostName === event.hostName);

		return {
			...state,
			preflight: replaceOrAppend(state.preflight, check, {
				checkName: event.checkName,
				hostName: event.hostName,
				status: event.ok ? 'ok' : 'failed',
				error: event.error,
				durationMs: event.durationMs,
			}),
		};
	},

	'interaction.requested': (state, event) => ({
		...state,
		pendingInteraction: {
			requestId: event.requestId,
			kind: event.kind,
			message: event.message,
			reason: event.reason,
			hostName: event.hostName,
			taskId: event.taskId,
		},
	}),

	'interaction.resolved': (state, event) => (
		state.pendingInteraction?.requestId === event.requestId ? { ...state, pendingInteraction: undefined } : state
	),

	'run.finished': (state, event) => ({ ...state, phase: 'finished', result: event.result, durationMs: event.durationMs }),
};
