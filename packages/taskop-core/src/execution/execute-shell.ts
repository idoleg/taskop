import { rawShell } from 'taskop-shell';
import type { CommandValue, RawShell } from 'taskop-shell';

import type { AnyContext, HostContext, RunServices } from '../context/index.ts';
import { createTransportCommand } from '../services/index.ts';
import type { CommandResult, MemoStore, Transport } from '../services/index.ts';
import { CoreError, parseDuration } from '../shared/index.ts';

import { buildEnvScript } from './command-env.ts';
import type { EnvScript } from './command-env.ts';
import { assertNoSecretArguments } from './command-values.ts';
import { abortCause, CommandFailedError, PreflightMutationError } from './exec-errors.ts';
import type { ReadOnlyPhase } from './exec-errors.ts';
import type { CommandOptions, ExecResult } from './exec.types.ts';
import { createStepResult, IgnoredFailure, runStep } from './run-step.ts';
import type { RemoteSecretExpression } from './secrets/index.ts';
import { startCommand } from './start-command.ts';

export interface ExecuteShellOptions {
	ctx: AnyContext;
	services: RunServices;
	transport: Transport;
	options: CommandOptions;
	// set when the context allows only `readOnly` commands
	readOnlyPhase?: ReadOnlyPhase;
	// only `remote` sets it: remote secrets in `env` are computed on its host and prepared once per host
	hostMemo?: MemoStore;
	// the codes that are an answer and not a failure, `[0]` by default; only `invoke` sets it
	exitCodes?: readonly number[];
	// the name of a `defineCommand` command for its failure; only `invoke` sets it
	commandName?: string;
}

interface ProcessOptions {
	readonly readOnly: boolean;
	readonly quiet: boolean;
	readonly secretStdout?: boolean;
	readonly input?: Buffer | string;
	readonly timeoutMs?: number;
	readonly stepId?: number;
	readonly condition?: boolean;
	readonly name?: string;
}

const executeProcess = async (
	{ ctx, services, transport }: ExecuteShellOptions,
	{ script, display, viaStdin }: EnvScript,
	{ readOnly, quiet, secretStdout = false, input, timeoutMs, stepId, condition, name }: ProcessOptions,
): Promise<CommandResult> => {
	const command = startCommand(services, {
		stepId,
		command: display,
		name,
		readOnly,
		quiet,
		unescaped: script.unescaped,
		condition,
		viaStdin,
	});
	const result = await transport.exec(createTransportCommand(script, { viaStdin }), {
		input,
		timeoutMs,
		signal: ctx.signal,
		onLine: (stream, line) => {
			if (!(secretStdout && stream === 'stdout')) {
				command.output(stream, line, quiet);
			}
		},
	});

	command.finish(result.exitCode, result.stopReason);

	return result;
};

const toFailure = (command: ExecuteShellOptions, display: string, result: CommandResult): CommandFailedError => {
	const { ctx, services, options, transport, commandName } = command;
	const { masker, events } = services;
	const errorOptions = result.stopReason === 'aborted' ? abortCause(ctx.signal) : undefined;

	return new CommandFailedError(
		{
			name: commandName,
			command: masker.mask(display),
			exitCode: result.exitCode,
			stopReason: result.stopReason,
			stdout: options.secretStdout ? '' : masker.mask(result.stdout),
			stderr: masker.mask(result.stderr),
			// `local` inside a task of a host still runs on this machine: the error must not blame the host
			host: transport === services.localTransport ? undefined : events.location.hostName,
		},
		errorOptions,
	);
};

const SuccessExitCodes: readonly number[] = [0];

const plainScript = (shell: RawShell): EnvScript => ({ script: shell, display: shell.text, viaStdin: false, remoteSecrets: [] });

// Conditions are read-only checks inside the same step; a stopped check is an error, not "condition is false".
const testCondition = async (command: ExecuteShellOptions, shell: RawShell, stepId?: number): Promise<boolean> => {
	const result = await executeProcess(command, plainScript(shell), { readOnly: true, quiet: true, stepId, condition: true });

	if (result.exitCode === null) {
		throw toFailure(command, shell.text, result);
	}

	return result.exitCode === 0;
};

const shouldRun = async (command: ExecuteShellOptions, stepId?: number): Promise<boolean> => {
	const { creates, removes, unless } = command.options;

	if (creates !== undefined && await testCondition(command, rawShell`test -e ${creates}`, stepId)) {
		return false;
	}

	if (removes !== undefined && !await testCondition(command, rawShell`test -e ${removes}`, stepId)) {
		return false;
	}

	if (unless !== undefined) {
		return !await testCondition(command, unless, stepId);
	}

	return true;
};

const notExecuted = (status: 'ok' | 'would-change'): ExecResult => ({
	...createStepResult(status),
	executed: false,
	exitCode: null,
	stdout: '',
	stderr: '',
});

// By `hostMemo`, not by the kind of the context: `local` inside a task runs on this machine, not on its host.
const remoteHost = ({ ctx, hostMemo }: ExecuteShellOptions): HostContext | undefined =>
	(hostMemo === undefined || ctx.kind === 'run' ? undefined : ctx);

const buildScript = (command: ExecuteShellOptions, shell: RawShell): EnvScript => {
	const { options, services } = command;

	if (options.env === undefined) {
		return plainScript(shell);
	}

	const host = remoteHost(command);
	const envScript = buildEnvScript(options.env, shell, {
		host: host && { name: host.host.name, connection: host.host.connection, vars: host.vars },
		masker: services.masker,
	});

	if (envScript.viaStdin && options.input !== undefined) {
		throw new CoreError('core.env.secret-with-input', {});
	}

	return envScript;
};

// The check of the source on the first use on a host, when it is not in `preflight`.
// Keyed by the function: keys of one source share it, so the source is checked once.
const prepareRemoteSecrets = async (command: ExecuteShellOptions, secrets: readonly RemoteSecretExpression[]): Promise<void> => {
	const host = remoteHost(command);
	const { hostMemo } = command;

	if (host === undefined || hostMemo === undefined) {
		return;
	}

	const prepares = [...new Set(secrets.flatMap((secret) => (secret.prepare ? [secret.prepare] : [])))];

	await prepares.reduce<Promise<void>>(
		async (previous, prepare) => {
			await previous;
			await hostMemo.getOrSet(prepare, async () => prepare(host));
		},
		Promise.resolve(),
	);
};

const stepNameOf = ({ ctx, options }: ExecuteShellOptions, display: string, readOnly: boolean): string => {
	const stepName = options.name ?? display;

	// a changing command does not run in `--check`, so no command line says what the step would do
	if (ctx.mode.check && !readOnly && stepName !== display) {
		return `${stepName}: ${display}`;
	}

	return stepName;
};

// The result of a step whose failure `ignoreErrors` turned into `ok`: what the failed command printed, if it ran.
const ignoredResult = (error: unknown): ExecResult => {
	const failure = error instanceof CommandFailedError ? error : undefined;

	return {
		...IgnoredFailure,
		executed: failure !== undefined,
		exitCode: failure?.exitCode ?? null,
		stdout: failure?.stdout ?? '',
		stderr: failure?.stderr ?? '',
	};
};

interface ProcessStep {
	readonly envScript: EnvScript;
	readonly readOnly: boolean;
	readonly timeoutMs: number | undefined;
	readonly stepId: number | undefined;
}

const runProcessStep = async (command: ExecuteShellOptions, step: ProcessStep): Promise<ExecResult> => {
	const { options, exitCodes = SuccessExitCodes } = command;
	const { envScript, readOnly, timeoutMs, stepId } = step;

	await prepareRemoteSecrets(command, envScript.remoteSecrets);

	const result = await executeProcess(command, envScript, {
		readOnly,
		quiet: options.quiet ?? false,
		secretStdout: options.secretStdout,
		input: options.input,
		timeoutMs,
		stepId,
		name: options.name,
	});
	const failed = result.exitCode === null || !exitCodes.includes(result.exitCode);

	if (failed && !options.nothrow) {
		throw toFailure(command, envScript.display, result);
	}

	// the result goes to the caller and its dumps: `stopReason` only when the command was stopped
	return {
		...createStepResult(readOnly ? 'ok' : 'changed'),
		executed: true,
		exitCode: result.exitCode,
		stopReason: result.stopReason,
		stdout: result.stdout,
		stderr: result.stderr,
	};
};

// Every call is a step: `readOnly` and a satisfied condition give `ok`, otherwise `changed`.
// A ready command: the caller has checked it for secrets.
export const executeScript = async (command: ExecuteShellOptions, shell: RawShell): Promise<ExecResult> => {
	const { ctx, services, options, readOnlyPhase } = command;
	const readOnly = options.readOnly ?? false;
	const envScript = buildScript(command, shell);
	// `--timeout` is the default for every command; the option of the call wins, `0` turns the timeout off
	const timeoutMs = options.timeout === undefined ? ctx.mode.timeoutMs : parseDuration(options.timeout);

	if (readOnlyPhase !== undefined && !readOnly) {
		throw new PreflightMutationError(services.masker.mask(envScript.display), readOnlyPhase);
	}

	return runStep(services, {
		name: stepNameOf(command, envScript.display, readOnly),
		ignoreErrors: options.ignoreErrors,
		ignored: ignoredResult,
		run: async (stepId) => {
			if (!await shouldRun(command, stepId)) {
				return notExecuted('ok');
			}

			// in `--check` only read-only commands run: the rest is reported with the command in the step name
			if (ctx.mode.check && !readOnly) {
				return notExecuted('would-change');
			}

			return runProcessStep(command, { envScript, readOnly, timeoutMs, stepId });
		},
	});
};

export const executeShell = async (
	command: ExecuteShellOptions,
	// a template with its `values`, or the words of the array form
	source: TemplateStringsArray | readonly CommandValue[],
	// checked by the type of the tag; JS callers and casts are caught by `rawShell` and the secret check
	values: readonly unknown[],
): Promise<ExecResult> => {
	const { masker } = command.services;

	if ('raw' in source) {
		assertNoSecretArguments(values, masker);

		return executeScript(command, rawShell(source, ...(values as readonly CommandValue[])));
	}

	assertNoSecretArguments(source, masker);

	return executeScript(command, rawShell(source));
};
