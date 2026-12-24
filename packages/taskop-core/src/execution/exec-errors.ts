import { TaskopError } from 'taskop-shell/errors';

import type { ContextKind } from '../context/index.ts';
import type { CommandStopReason } from '../services/index.ts';
import type { CoreThrownErrorDetails } from '../shared/index.ts';

export interface CommandFailure {
	// the name of a `defineCommand` command
	readonly name?: string;
	// already masked
	readonly command: string;
	readonly exitCode: number | null;
	readonly stopReason?: CommandStopReason;
	readonly stdout: string;
	readonly stderr: string;
	// absent for local commands outside of a host
	readonly host?: string;
}

// The reason of a failure is at the end of stderr; the whole of it stays in `stderr` and in the events of the log.
const MessageStderrLines = 20;
const MessageStderrLength = 4000;

const stderrTail = (stderr: string): string => {
	const lines = stderr.split('\n');
	const tail = lines.slice(-MessageStderrLines).join('\n');

	return tail.length > MessageStderrLength ? tail.slice(-MessageStderrLength) : tail;
};

type CommandFailedDetails = CoreThrownErrorDetails['core.command.failed'];

const toDetails = (failure: CommandFailure): CommandFailedDetails => {
	const stderr = failure.stderr.trim();
	const tail = stderrTail(stderr);

	return {
		commandName: failure.name,
		command: failure.command,
		exitCode: failure.exitCode,
		stopReason: failure.stopReason,
		host: failure.host,
		stderrTail: tail,
		stderrCut: tail.length < stderr.length,
	};
};

/** A command exited with a non-zero code, was stopped by its timeout or aborted. */
export class CommandFailedError extends TaskopError<'core.command.failed', CommandFailedDetails> {
	// the name of a `defineCommand` command: `name` itself is the name of the error
	readonly commandName?: string;
	readonly command: string;
	readonly exitCode: number | null;
	readonly stopReason?: CommandStopReason;
	readonly stdout: string;
	readonly stderr: string;
	readonly host?: string;

	public constructor(failure: CommandFailure, options?: ErrorOptions) {
		super('core.command.failed', toDetails(failure), options);
		this.commandName = failure.name;
		this.command = failure.command;
		this.exitCode = failure.exitCode;
		this.stopReason = failure.stopReason;
		this.stdout = failure.stdout;
		this.stderr = failure.stderr;
		this.host = failure.host;
	}
}

/**
 * The `cause` of a command stopped by its signal: the reason of the abort — `ContextExpiredError` when its task ended,
 * so an un-awaited command can be told from a real failure. `undefined` for a signal that didn't fire.
 */
export const abortCause = (signal: AbortSignal): ErrorOptions | undefined => (
	signal.aborted ? { cause: signal.reason } : undefined
);

// The contexts where only `readOnly` commands are allowed.
export type ReadOnlyPhase = Extract<ContextKind, 'preflight' | 'run'>;

/** Preflight checks and connecting to hosts may only read: a mutating command there is a bug in the check. */
export class PreflightMutationError extends TaskopError<'core.command.read-only', CoreThrownErrorDetails['core.command.read-only']> {
	public constructor(command: string, phase: ReadOnlyPhase) {
		super('core.command.read-only', { phase, command });
	}
}

/** A secret as an argument of a command: arguments are seen in `ps` and the logs of ssh. */
export class SecretArgumentError
	extends TaskopError<'core.command.secret-argument', CoreThrownErrorDetails['core.command.secret-argument']> {
	public constructor(position: number, kind: 'local' | 'remote' = 'local') {
		super('core.command.secret-argument', { position, kind });
	}
}
