import type { StructuredPatch } from 'diff';
import type { TaskopText } from 'taskop-shell/errors';

import type { CommandStopReason, InteractionKind } from '../../shared/index.ts';

// The words of the run events that the services, the execution engine and the primitives speak: the events
// a context emits through its scope and the interaction events. The whole `RunEvent` with the plan and the result
// is in `run-model`.

export type StepStatus = 'changed' | 'failed' | 'ok' | 'skipped' | 'would-change';
export type CommandStream = 'stderr' | 'stdout';
// in `shared`: the details of coded errors use them too
export type { CommandStopReason, InteractionKind } from '../../shared/index.ts';
export type LogLevel = 'debug' | 'info' | 'warn';

// Added by the event bus to every event.
export interface EventEnvelope {
	readonly runId: string;
	readonly timestamp: number;
}

export interface BusEvent extends EventEnvelope {
	readonly type: string;
}

export type WithoutEnvelope<Event> = Event extends EventEnvelope ? Omit<Event, keyof EventEnvelope> : never;

// A step belongs either to a task or to a deferred action. Steps nest: `remote` inside `apply` of `ensure` is
// a step of its own with `parentStepId` of the `ensure`; only steps without a parent make the status of the task.
export interface StepStartedEvent extends EventEnvelope {
	readonly type: 'step.started';
	readonly hostName: string;
	readonly taskId?: string;
	readonly actionName?: string;
	readonly stepId: number;
	readonly parentStepId?: number;
	readonly name: string;
	// a failure inside the step doesn't stop the task: the nested failures come with `ignored`
	readonly ignoreErrors?: true;
}

export interface StepFinishedEvent extends EventEnvelope {
	readonly type: 'step.finished';
	readonly hostName: string;
	readonly taskId?: string;
	readonly actionName?: string;
	readonly stepId: number;
	readonly parentStepId?: number;
	readonly name: string;
	readonly status: StepStatus;
	readonly ignored?: true;
	readonly diff?: StructuredPatch;
	readonly durationMs: number;
}

// Where a command or a log message comes from: filled in by the event scope of the context.
// `hostName` is absent for local commands outside of a host (`local` in RunContext);
// `taskId` or `actionName` — the task or the deferred action that ran it.
export interface EventLocation {
	readonly hostName?: string;
	readonly taskId?: string;
	readonly actionName?: string;
}

export interface CommandStartedEvent extends EventEnvelope, EventLocation {
	readonly type: 'command.started';
	readonly commandId: number;
	readonly stepId?: number;
	readonly command: string;
	// shown instead of `command` without `--verbose`: a long script says little by its first line
	readonly name?: string;
	readonly readOnly: boolean;
	// a detail of an operation (`write file` of `file.content`): the console shows it only with `--verbose` or a failure
	readonly quiet?: true;
	readonly transmittedViaStdin: boolean;
	// the command contains shell code inserted without escaping: `raw()` or an `unless` string
	readonly unescaped?: true;
	// a check of `creates`/`removes`/`unless` inside the step of the command, not the command itself
	readonly condition?: true;
}

export interface CommandOutputEvent extends EventEnvelope, EventLocation {
	readonly type: 'command.output';
	readonly commandId: number;
	readonly stream: CommandStream;
	readonly line: string;
	readonly quiet: boolean;
}

export interface CommandFinishedEvent extends EventEnvelope, EventLocation {
	readonly type: 'command.finished';
	readonly commandId: number;
	// `null` — the process was stopped, see `reason`
	readonly exitCode: number | null;
	readonly reason?: CommandStopReason;
	readonly durationMs: number;
}

export interface DeferredRequestedEvent extends EventEnvelope {
	readonly type: 'deferred.requested';
	readonly hostName: string;
	readonly taskId: string;
	readonly actionName: string;
}

// `reboot(ctx)`: the task waits for the host, so both events belong to it
export interface HostRebootingEvent extends EventEnvelope, EventLocation {
	readonly type: 'host.rebooting';
	// from `reboot(ctx).require(reason)` and the coded reasons of the core (a newer kernel); empty — no reasons were given
	readonly reasons: readonly TaskopText[];
}

export interface HostRebootedEvent extends EventEnvelope, EventLocation {
	readonly type: 'host.rebooted';
	// from the reboot command until the host answered with a new boot id
	readonly downtimeMs: number;
}

export interface ConnectionEndpoint {
	readonly host: string;
	readonly port?: number;
	readonly user?: string;
}

// 'useRegular' — `connection(ctx).useRegular()` in a task; 'fallback' — a new connection over `bootstrapConnection`
// was not established, and the regular one answered
export type ReconnectReason = 'fallback' | 'useRegular';

// The commands of the host go over another connection from now on; only in a `--bootstrap` run.
export interface HostReconnectedEvent extends EventEnvelope, EventLocation {
	readonly type: 'host.reconnected';
	readonly from: ConnectionEndpoint;
	readonly to: ConnectionEndpoint;
	readonly reason: ReconnectReason;
}

export interface InteractionRequestedEvent extends EventEnvelope {
	readonly type: 'interaction.requested';
	readonly requestId: number;
	readonly kind: InteractionKind;
	readonly message: TaskopText;
	readonly reason?: string;
	readonly hostName?: string;
	readonly taskId?: string;
}

export interface InteractionResolvedEvent extends EventEnvelope {
	readonly type: 'interaction.resolved';
	readonly requestId: number;
}

// Messages of the core itself (e.g. a failed listener) have no location.
export type LogTableCell = number | TaskopText;

export interface LogTableColumn<Key extends string = string> {
	readonly key: Key;
	readonly label: TaskopText;
	// `left` by default; numbers and sizes read better on the right
	readonly align?: 'left' | 'right';
}

// A structure, not text: the log file, `--output json` and the TUI draw it each their own way.
export interface LogTable<Key extends string = string> {
	readonly title?: TaskopText;
	readonly columns: readonly LogTableColumn<Key>[];
	readonly rows: readonly Readonly<Record<Key, LogTableCell>>[];
}

export interface LogEvent extends EventEnvelope, EventLocation {
	readonly type: 'log';
	readonly level: LogLevel;
	// a string of user code goes as is; a library says a coded text
	readonly message: TaskopText;
}

export interface LogTableEvent extends EventEnvelope, EventLocation, LogTable {
	readonly type: 'log.table';
	readonly level: LogLevel;
}

// What `log.dump` turns any value into: JSON as is, so that the log file keeps it and the masker reaches every string.
// What JSON has no place for is a string marker: `[undefined]`, `[Function name]`, `[Circular]`, `<Buffer 1.2 KB>`.
export type DumpValue = boolean | null | number | readonly DumpValue[] | string | { readonly [key: string]: DumpValue };

export interface LogValue {
	readonly label: TaskopText;
	// a secret one is masked by the bus, like any registered secret
	readonly value: string;
	readonly secret: boolean;
}

// From `log(ctx).values`: the record of the run. `inTerminal` — the block was already shown by `Interaction`
// (secret values there unmasked), so a console reporter doesn't draw it again.
export interface LogValuesEvent extends EventEnvelope, EventLocation {
	readonly type: 'log.values';
	readonly level: LogLevel;
	readonly message: TaskopText;
	readonly values: readonly LogValue[];
	readonly inTerminal: boolean;
}

export interface LogDumpEvent extends EventEnvelope, EventLocation {
	readonly type: 'log.dump';
	readonly level: LogLevel;
	readonly title?: TaskopText;
	readonly value: DumpValue;
}

// What a context emits through its event scope.
export type ScopedEvent
	= CommandFinishedEvent
		| CommandOutputEvent
		| CommandStartedEvent
		| DeferredRequestedEvent
		| HostRebootedEvent
		| HostReconnectedEvent
		| HostRebootingEvent
		| LogDumpEvent
		| LogEvent
		| LogTableEvent
		| LogValuesEvent
		| StepFinishedEvent
		| StepStartedEvent;

export type InteractionEvent = InteractionRequestedEvent | InteractionResolvedEvent;

type WithoutLocation<Event> = Event extends EventEnvelope ? Omit<WithoutEnvelope<Event>, keyof EventLocation> : never;

// What primitives emit through the event scope of their context: the scope adds the location.
// Fields of the event win, so `deferred.requested` keeps the name of the requested action in `actionName`.
export type ScopedEventInput
	= | WithoutLocation<Exclude<ScopedEvent, DeferredRequestedEvent>>
		| Omit<WithoutEnvelope<DeferredRequestedEvent>, 'hostName' | 'taskId'>;
