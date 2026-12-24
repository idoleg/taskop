import type { ConfigLoadInfo, Host, ValidatedConfig } from '../../config/index.ts';
import type {
	ContextBinding,
	ContextConnection,
	HostResources,
	RunContext,
	RunData,
	RunMode,
	RunResources,
	VarsRecord,
} from '../../context/index.ts';
import type { StepStatus } from '../../execution/index.ts';
import type { Plan, RunRequest } from '../../plan/index.ts';
import type { RunEventBus } from '../../run-model/index.ts';
import type { Clock, SshConnection, Transport } from '../../services/index.ts';
import type { SerializedError } from '../../shared/index.ts';

export type TransportFactory = (connection: SshConnection, host: Host) => Transport;

// Everything the phases of one run share; created by `startRun`, never exposed.
export interface RunSetup {
	readonly config: ValidatedConfig;
	// how the config was loaded; absent when the caller of `startRun` doesn't tell
	readonly configLoad?: ConfigLoadInfo;
	readonly request: RunRequest;
	readonly plan: Plan;
	readonly mode: RunMode;
	readonly bus: RunEventBus;
	readonly clock: Clock;
	readonly run: RunResources;
	readonly runData: RunData;
	readonly signal: AbortSignal;
	readonly createTransport: TransportFactory;
	readonly steps: StepTracker;
	// set by `--fail-fast` after the first failure: the rest of the run is skipped
	readonly stop: () => void;
	// «abort» of `--step`: the same as Ctrl+C — the rest is skipped as `aborted`, deferred actions too
	readonly abort: () => void;
	readonly isStopped: () => boolean;
	// every transport created in the run, closed at the end even if connecting failed
	readonly transports: Transport[];
}

// The setup once the vars of the run are resolved: connecting, preflight and the hosts work with it.
export interface RunSession extends RunSetup {
	// the config vars with `--var` are in `runContext.vars`
	readonly runContext: RunContext;
}

// The declared vars of the tasks and checks of the plan on one host, already checked against their schemas.
export interface HostDeclaredVars {
	// by task id
	readonly tasks: ReadonlyMap<string, VarsRecord>;
	// by check name
	readonly checks: ReadonlyMap<string, VarsRecord>;
}

export interface ConnectedHost {
	readonly host: Host;
	// the regular connection, also in a `--bootstrap` run: what `ctx.host.connection` shows
	readonly connection: ContextConnection;
	// `ctx.host.bootstrapConnection`: only in a `--bootstrap` run, when it differs from the regular one
	readonly bootstrapConnection?: ContextConnection;
	// own vars of the host, functions already called; contexts get them over the config ones
	readonly vars: VarsRecord;
	readonly declared: HostDeclaredVars;
	readonly resources: HostResources;
}

// How a host, a task or a deferred action ended.
export interface Outcome {
	readonly status: StepStatus;
	readonly error?: SerializedError;
}

export interface StepLocation {
	readonly hostName: string;
	readonly taskId?: string;
	readonly actionName?: string;
}

// Collects the statuses of the top-level steps of one task or deferred action: their maximum is the status of the task.
export interface StepTracker {
	track: (location: StepLocation) => () => readonly StepStatus[];
}

// `ctx.vars` of a context on the host: the config < the host < `--var` as text, and the declared vars over them.
export const contextVars = (session: RunSession, connected: ConnectedHost, declared: VarsRecord = {}): VarsRecord =>
	Object.freeze({
		...session.runContext.vars,
		...connected.vars,
		...session.mode.vars,
		...declared,
	});

// What a context on the host gets of it: `ctx.host` and `ctx.vars`.
export const contextBinding = ({ host, connection, bootstrapConnection }: ConnectedHost, vars: VarsRecord): ContextBinding => ({
	name: host.name,
	connection,
	bootstrapConnection,
	vars,
});

export const createStepTracker = (bus: RunEventBus): StepTracker => ({
	track: (location) => {
		const statuses: StepStatus[] = [];
		const unsubscribe = bus.subscribe((event) => {
			const belongs = event.type === 'step.finished'
				&& event.hostName === location.hostName
				&& event.taskId === location.taskId
				&& event.actionName === location.actionName;

			// only top-level steps: a nested one is already in the result of its parent (`apply` of `ensure` returning
			// `false` makes it `ok` whatever its commands did); an ignored failure (`ignoreErrors`) doesn't fail the task
			if (belongs && event.parentStepId === undefined && !event.ignored) {
				statuses.push(event.status);
			}
		});

		return () => {
			unsubscribe();

			return statuses;
		};
	},
});
