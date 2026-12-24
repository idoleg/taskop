import type { TaskopText } from 'taskop-shell/errors';

import type { RunMode } from '../../context/index.ts';
import type { StatusCounters, StepStatus } from '../../execution/index.ts';
import type { Plan } from '../../plan/index.ts';
import type { CoreIssue, CoreText } from '../../shared/index.ts';
import type {
	CommandStream,
	ConnectionEndpoint,
	DumpValue,
	InteractionKind,
	LogLevel,
	LogTable,
	TaskSkipReason,
} from '../run-event.types.ts';
import type { RunResult, SerializedError, TimedCommand, TimedStep } from '../run-result.types.ts';

// `rejected` — a plan with errors, the run never started
export type RunPhase = 'finished' | 'idle' | 'rejected' | 'running';

export interface RunRejection {
	readonly errors: readonly CoreIssue[];
	readonly warnings: readonly CoreText[];
}
export type ConnectionStatus = 'connected' | 'connecting' | 'failed' | 'pending';
export type ProgressStatus = 'pending' | 'running' | StepStatus;

export interface PreflightState {
	readonly checkName: string;
	readonly hostName?: string;
	readonly status: 'failed' | 'ok' | 'running';
	readonly error?: SerializedError;
	readonly durationMs?: number;
}

export interface StepState {
	readonly id: number;
	// the step this one runs inside, e.g. the `ensure` of a `remote` in its `apply`
	readonly parentId?: number;
	readonly name: string;
	readonly status: ProgressStatus;
	readonly ignored?: true;
	readonly durationMs?: number;
}

export interface TaskState {
	readonly id: string;
	readonly status: ProgressStatus;
	readonly skipReason?: TaskSkipReason;
	readonly durationMs?: number;
	readonly steps: readonly StepState[];
}

export interface DeferredState {
	readonly name: string;
	readonly status: 'requested' | ProgressStatus;
	readonly durationMs?: number;
}

export interface CommandOutputLine {
	readonly kind: 'command';
	readonly commandId: number;
	readonly stream: CommandStream;
	readonly line: string;
	readonly quiet: boolean;
}

export interface LogOutputLine {
	readonly kind: 'log';
	readonly level: LogLevel;
	readonly message: TaskopText;
}

export interface TableOutputLine {
	readonly kind: 'table';
	readonly level: LogLevel;
	readonly table: LogTable;
}

export interface DumpOutputLine {
	readonly kind: 'dump';
	readonly level: LogLevel;
	readonly title?: TaskopText;
	readonly value: DumpValue;
}

export type OutputLine = CommandOutputLine | DumpOutputLine | LogOutputLine | TableOutputLine;

export interface HostState {
	readonly name: string;
	readonly connection: ConnectionStatus;
	readonly connectDurationMs?: number;
	// where the commands of the host go: from `host.connecting`, then `host.reconnected`
	readonly endpoint?: ConnectionEndpoint;
	readonly status: ProgressStatus;
	readonly error?: SerializedError;
	readonly durationMs?: number;
	// between `host.rebooting` and `host.rebooted`
	readonly rebooting?: boolean;
	readonly tasks: readonly TaskState[];
	readonly deferred: readonly DeferredState[];
	// by tasks and deferred actions, not by steps (like PLAY RECAP)
	readonly counters: StatusCounters;
	// the last `OutputTailSize` lines
	readonly output: readonly OutputLine[];
}

export interface ActiveCommand {
	readonly commandId: number;
	readonly hostName?: string;
	readonly taskId?: string;
	readonly command: string;
	readonly name?: string;
	readonly readOnly: boolean;
	// event timestamp, for a live timer
	readonly startedAt: number;
}

export interface PendingInteraction {
	readonly requestId: number;
	readonly kind: InteractionKind;
	readonly message: TaskopText;
	readonly reason?: string;
	readonly hostName?: string;
	readonly taskId?: string;
}

export interface RunState {
	readonly runId?: string;
	readonly phase: RunPhase;
	readonly plan?: Plan;
	readonly mode?: RunMode;
	readonly startedAt?: number;
	readonly durationMs?: number;
	readonly preflight: readonly PreflightState[];
	readonly hosts: readonly HostState[];
	readonly activeCommands: readonly ActiveCommand[];
	// output of commands and logs that don't belong to a host
	readonly localOutput: readonly OutputLine[];
	readonly pendingInteraction?: PendingInteraction;
	readonly slowestSteps: readonly TimedStep[];
	readonly slowestCommands: readonly TimedCommand[];
	readonly result?: RunResult;
	readonly rejection?: RunRejection;
}
