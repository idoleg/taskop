import type { RunEventHandlers } from './run-event-handlers.types.ts';
import type { DeferredState } from './run-state.types.ts';
import { countStatus, updateHost } from './update-run-state.ts';

type HostHandlers = Pick<
	RunEventHandlers,
	| 'deferred.finished'
	| 'deferred.requested'
	| 'deferred.started'
	| 'host.connected'
	| 'host.connecting'
	| 'host.failed'
	| 'host.finished'
	| 'host.rebooted'
	| 'host.rebooting'
	| 'host.reconnected'
>;

const updateDeferred = (deferred: readonly DeferredState[], actionName: string, update: Partial<DeferredState>): DeferredState[] =>
	deferred.map((action) => (action.name === actionName ? { ...action, ...update } : action));

export const hostHandlers: HostHandlers = {
	'host.connecting': (state, event) =>
		updateHost(state, event.hostName, (host) => ({
			...host,
			connection: 'connecting',
			endpoint: {
				host: event.connection.host,
				port: event.connection.port,
				user: event.connection.user,
			},
		})),

	'host.reconnected': (state, event) => (
		event.hostName === undefined ? state : updateHost(state, event.hostName, (host) => ({ ...host, endpoint: event.to }))
	),

	'host.connected': (state, event) =>
		updateHost(state, event.hostName, (host) => ({ ...host, connection: 'connected', connectDurationMs: event.durationMs })),

	'host.failed': (state, event) =>
		updateHost(state, event.hostName, (host) => ({ ...host, connection: 'failed', status: 'failed', error: event.error })),

	'deferred.requested': (state, event) =>
		updateHost(state, event.hostName, (host) => ({
			...host,
			deferred: host.deferred.some((action) => action.name === event.actionName)
				? host.deferred
				: [...host.deferred, { name: event.actionName, status: 'requested' }],
		})),

	'deferred.started': (state, event) =>
		updateHost(state, event.hostName, (host) => ({
			...host,
			deferred: updateDeferred(host.deferred, event.actionName, { status: 'running' }),
		})),

	// a deferred action changes the host like a task, so it is counted with them (as handlers in Ansible)
	'deferred.finished': (state, event) =>
		updateHost(state, event.hostName, (host) => ({
			...host,
			counters: countStatus(host.counters, event.status),
			deferred: updateDeferred(host.deferred, event.actionName, { status: event.status, durationMs: event.durationMs }),
		})),

	// the scope of a host context always sets `hostName`; the check only narrows the optional field of the location
	'host.rebooting': (state, event) => (
		event.hostName === undefined ? state : updateHost(state, event.hostName, (host) => ({ ...host, rebooting: true }))
	),

	'host.rebooted': (state, event) => (
		event.hostName === undefined
			? state
			: updateHost(state, event.hostName, (host) => ({ ...host, rebooting: false }))
	),

	'host.finished': (state, event) =>
		updateHost(state, event.hostName, (host) => ({ ...host, status: event.status, durationMs: event.durationMs })),
};
