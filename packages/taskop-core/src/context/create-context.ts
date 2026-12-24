import { createContextSignal } from './context-registry.ts';
import type {
	ContextConnection,
	DeferredActionContext,
	HostData,
	HostVarsContext,
	PreflightContext,
	RunContext,
	RunData,
	TaskContext,
	VarsRecord,
} from './context.types.ts';

// The host of a context and its vars, already merged with the vars of the config.
export interface ContextBinding {
	readonly name: string;
	readonly connection: ContextConnection;
	readonly bootstrapConnection?: ContextConnection;
	readonly vars: VarsRecord;
}

// Contexts are frozen data objects: the runner creates a new one for every phase, task and deferred action.
export const createRunContext = ({ mode, signal }: RunData, vars: VarsRecord): RunContext => (
	Object.freeze({ kind: 'run', mode, signal, vars })
);

export const createHostVarsContext = (
	run: RunData,
	vars: VarsRecord,
	host: { readonly name: string; readonly connection: ContextConnection },
): HostVarsContext => (
	Object.freeze({
		...createRunContext(run, vars),
		host: Object.freeze({ name: host.name, connection: Object.freeze({ ...host.connection }) }),
	})
);

const createHostData = (run: RunData, binding: ContextBinding, signal: AbortSignal): HostData => {
	const bootstrapConnection = binding.bootstrapConnection ? Object.freeze({ ...binding.bootstrapConnection }) : undefined;

	return {
		mode: run.mode,
		signal,
		host: Object.freeze({
			name: binding.name,
			connection: Object.freeze({ ...binding.connection }),
			bootstrapConnection,
		}),
		vars: binding.vars,
	};
};

// A check, a task and a deferred action have their own signal (`createContextSignal`); a run context keeps the run's.
export const createPreflightContext = (run: RunData, binding: ContextBinding): PreflightContext =>
	createContextSignal(
		run.signal,
		(signal) => Object.freeze({ kind: 'preflight', ...createHostData(run, binding, signal) }),
	);

export const createTaskContext = (run: RunData, binding: ContextBinding, taskId: string): TaskContext =>
	createContextSignal(
		run.signal,
		(signal) => Object.freeze({ kind: 'task', ...createHostData(run, binding, signal), taskId }),
	);

export const createDeferredActionContext = (run: RunData, binding: ContextBinding, actionName: string): DeferredActionContext =>
	createContextSignal(
		run.signal,
		(signal) => Object.freeze({ kind: 'deferred', ...createHostData(run, binding, signal), actionName }),
	);
