import type { RunEventHandlers } from './run-event-handlers.types.ts';
import type { RunState } from './run-state.types.ts';
import { countStatus, insertSlowest, replaceOrAppend, updateHostTask } from './update-run-state.ts';

type TaskHandlers = Pick<RunEventHandlers, 'step.finished' | 'step.started' | 'task.finished' | 'task.skipped' | 'task.started'>;

export const taskHandlers: TaskHandlers = {
	'task.started': (state, event) =>
		updateHostTask(state, event, (task) => ({ ...task, status: 'running' }), (host) => ({ ...host, status: 'running' })),

	'task.finished': (state, event) =>
		updateHostTask(
			state,
			event,
			(task) => ({ ...task, status: event.status, durationMs: event.durationMs }),
			(host) => ({ ...host, counters: countStatus(host.counters, event.status) }),
		),

	'task.skipped': (state, event) =>
		updateHostTask(
			state,
			event,
			(task) => ({ ...task, status: 'skipped', skipReason: event.reason }),
			(host) => ({ ...host, counters: countStatus(host.counters, 'skipped') }),
		),

	// steps of deferred actions have no task: they are only counted in the slowest steps
	'step.started': (state, event) => {
		const { hostName, taskId } = event;

		if (taskId === undefined) {
			return state;
		}

		return updateHostTask(state, { hostName, taskId }, (task) => ({
			...task,
			steps: [...task.steps, {
				id: event.stepId,
				parentId: event.parentStepId,
				name: event.name,
				status: 'running',
			}],
		}));
	},

	'step.finished': (state, event) => {
		const { hostName, taskId } = event;
		const withSlowest: RunState = {
			...state,
			slowestSteps: insertSlowest(state.slowestSteps, {
				hostName,
				taskId,
				actionName: event.actionName,
				name: event.name,
				durationMs: event.durationMs,
			}),
		};

		if (taskId === undefined) {
			return withSlowest;
		}

		const finished = {
			id: event.stepId,
			parentId: event.parentStepId,
			name: event.name,
			status: event.status,
			ignored: event.ignored,
			durationMs: event.durationMs,
		};

		return updateHostTask(withSlowest, { hostName, taskId }, (task) => ({
			...task,
			steps: replaceOrAppend(task.steps, task.steps.find((step) => step.id === event.stepId), finished),
		}));
	},
};
