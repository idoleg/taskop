import type { ConfigLoadInfo } from '../config/index.ts';
import type { RunMode } from '../context/index.ts';
import type { Plan, RunRequest } from '../plan/index.ts';
import type {
	CommandFinishedEvent,
	CommandOutputEvent,
	CommandStartedEvent,
	DeferredRequestedEvent,
	EventEnvelope,
	HostRebootedEvent,
	HostRebootingEvent,
	HostReconnectedEvent,
	InteractionRequestedEvent,
	InteractionResolvedEvent,
	LogDumpEvent,
	LogEvent,
	LogTableEvent,
	LogValuesEvent,
	StepFinishedEvent,
	StepStartedEvent,
	StepStatus,
	WithoutEnvelope,
} from '../services/index.ts';
import type { CoreIssue, CoreText } from '../shared/index.ts';

import type { RunResult, SerializedError } from './run-result.types.ts';

// The events a context emits and their words live with the services, which carry them; here — the run as a whole.
export type {
	CommandFinishedEvent,
	CommandOutputEvent,
	CommandStartedEvent,
	CommandStopReason,
	CommandStream,
	ConnectionEndpoint,
	DeferredRequestedEvent,
	DumpValue,
	EventLocation,
	HostRebootedEvent,
	HostRebootingEvent,
	HostReconnectedEvent,
	InteractionKind,
	InteractionRequestedEvent,
	InteractionResolvedEvent,
	LogDumpEvent,
	LogEvent,
	LogLevel,
	LogTable,
	LogTableCell,
	LogTableColumn,
	LogTableEvent,
	LogValue,
	LogValuesEvent,
	ReconnectReason,
	ScopedEventInput,
	StepFinishedEvent,
	StepStartedEvent,
} from '../services/index.ts';

// 'preflight-failed' — a preflight check failed, so no task of the run started; 'declined' — a dangerous task
// was not confirmed; 'step-skip' — skipped in `--step`
export type TaskSkipReason = 'aborted' | 'declined' | 'filtered' | 'host-failed' | 'preflight-failed' | 'step-skip';

// The first event of every run: the run exists, `runId` is known, nothing is checked yet.
export interface RunCreatedEvent extends EventEnvelope {
	readonly type: 'run.created';
}

// After `run.created` when the run is given how its config was loaded (the facade always does).
export interface ConfigLoadedEvent extends EventEnvelope, ConfigLoadInfo {
	readonly type: 'config.loaded';
}

// A plan with errors: nothing runs, this is the last event of the run.
export interface RunRejectedEvent extends EventEnvelope {
	readonly type: 'run.rejected';
	readonly request: RunRequest;
	readonly errors: readonly CoreIssue[];
	readonly warnings: readonly CoreText[];
}

export interface RunStartedEvent extends EventEnvelope {
	readonly type: 'run.started';
	readonly request: RunRequest;
	readonly plan: Plan;
	readonly mode: RunMode;
}

export interface PreflightStartedEvent extends EventEnvelope {
	readonly type: 'preflight.started';
	readonly checkName: string;
	// absent — the check runs once for the whole run
	readonly hostName?: string;
}

export interface PreflightFinishedEvent extends EventEnvelope {
	readonly type: 'preflight.finished';
	readonly checkName: string;
	readonly hostName?: string;
	readonly ok: boolean;
	readonly error?: SerializedError;
	readonly durationMs: number;
}

export interface HostConnectingEvent extends EventEnvelope {
	readonly type: 'host.connecting';
	readonly hostName: string;
	readonly connection: {
		readonly host: string;
		readonly port?: number;
		readonly user?: string;
		readonly jumpHostName?: string;
	};
}

export interface HostConnectedEvent extends EventEnvelope {
	readonly type: 'host.connected';
	readonly hostName: string;
	readonly durationMs: number;
	// the connection kept by an earlier run (`keepConnections`) was reused: it keeps the route it was opened over
	readonly keptConnection: boolean;
	// the outermost first; only when the host is behind jump hosts
	readonly jumpHosts?: readonly { readonly name: string; readonly keptConnection: boolean }[];
}

export interface HostFailedEvent extends EventEnvelope {
	readonly type: 'host.failed';
	readonly hostName: string;
	readonly error: SerializedError;
	readonly durationMs: number;
}

export interface TaskStartedEvent extends EventEnvelope {
	readonly type: 'task.started';
	readonly hostName: string;
	readonly taskId: string;
}

export interface TaskFinishedEvent extends EventEnvelope {
	readonly type: 'task.finished';
	readonly hostName: string;
	readonly taskId: string;
	readonly status: StepStatus;
	// only with 'failed'
	readonly error?: SerializedError;
	readonly durationMs: number;
}

export interface TaskSkippedEvent extends EventEnvelope {
	readonly type: 'task.skipped';
	readonly hostName: string;
	readonly taskId: string;
	readonly reason: TaskSkipReason;
}

export interface DeferredStartedEvent extends EventEnvelope {
	readonly type: 'deferred.started';
	readonly hostName: string;
	readonly actionName: string;
}

export interface DeferredFinishedEvent extends EventEnvelope {
	readonly type: 'deferred.finished';
	readonly hostName: string;
	readonly actionName: string;
	readonly status: StepStatus;
	readonly durationMs: number;
}

export interface HostFinishedEvent extends EventEnvelope {
	readonly type: 'host.finished';
	readonly hostName: string;
	readonly status: StepStatus;
	readonly durationMs: number;
}

export interface RunFinishedEvent extends EventEnvelope {
	readonly type: 'run.finished';
	readonly result: RunResult;
	readonly durationMs: number;
}

export type RunEvent
	= CommandFinishedEvent
		| CommandOutputEvent
		| ConfigLoadedEvent
		| CommandStartedEvent
		| DeferredFinishedEvent
		| DeferredRequestedEvent
		| DeferredStartedEvent
		| HostConnectedEvent
		| HostConnectingEvent
		| HostFailedEvent
		| HostFinishedEvent
		| HostRebootedEvent
		| HostReconnectedEvent
		| HostRebootingEvent
		| InteractionRequestedEvent
		| InteractionResolvedEvent
		| LogDumpEvent
		| LogEvent
		| LogTableEvent
		| LogValuesEvent
		| PreflightFinishedEvent
		| PreflightStartedEvent
		| RunCreatedEvent
		| RunFinishedEvent
		| RunRejectedEvent
		| RunStartedEvent
		| StepFinishedEvent
		| StepStartedEvent
		| TaskFinishedEvent
		| TaskSkippedEvent
		| TaskStartedEvent;

export type RunEventType = RunEvent['type'];

// What the core emits: `runId` and `timestamp` are added by the event bus.
export type RunEventInput = WithoutEnvelope<RunEvent>;
