import type { CheckedArguments, CommandValue, RawShell } from 'taskop-shell';

import type { CommandStopReason } from '../services/index.ts';
import type { Duration } from '../shared/index.ts';

import type { CommandEnv } from './command-env.ts';
import type { StepResult } from './step.types.ts';

export interface CommandOptions {
	// the command changes nothing: runs in `--check` and preflight, status `ok`, hidden in the console by default
	readonly readOnly?: boolean;
	// a non-zero exit code is returned in the result instead of thrown
	readonly nothrow?: boolean;
	// the command and its output are hidden in the console (except `--verbose` and a failure) but written to the log
	readonly quiet?: boolean;
	// stdout is a secret (e.g. `op read`): it is returned in the result only — no events, no log, not in errors.
	// `quiet` is not enough: the value is masked only after it was read, so the log would get it in plain text
	readonly secretStdout?: boolean;
	// stdin of the command, the way to pass secrets
	readonly input?: Buffer | string;
	// environment of the command: plain strings, local `SecretValue`s and remote secrets computed on the host.
	// A local secret sends the whole script through stdin, so it can't be combined with `input`
	readonly env?: CommandEnv;
	// skip the command if the path exists
	readonly creates?: string;
	// run the command only if the path exists
	readonly removes?: string;
	// skip the command if this shell code exits with 0. Only `rawShell`: a plain string would be code, and a JS template
	// with a value in it — an injection nobody sees
	readonly unless?: RawShell;
	readonly timeout?: Duration;
	// the failure doesn't stop the task: status `failed` with `ignored`
	readonly ignoreErrors?: boolean;
	// the name of the step and of the console line instead of the command, for a long script (`facts`);
	// the command is still in its events and is shown with `--verbose`
	readonly name?: string;
}

export interface ExecResult extends StepResult {
	// `false` — skipped by `creates`/`unless`/`removes` or not run in `--check`
	readonly executed: boolean;
	// `null` — not executed or stopped, see `stopReason`
	readonly exitCode: number | null;
	readonly stopReason?: CommandStopReason;
	readonly stdout: string;
	readonly stderr: string;
}

/**
 * remote(ctx)`cmd ${value}` or remote(ctx)(['cmd', value]), the array form: every string of it is one word, no shell code.
 * Only options before it, no modifier methods. A secret is rejected by the type.
 */
export interface CommandTag {
	<const Values extends readonly CommandValue[]>(strings: TemplateStringsArray, ...values: CheckedArguments<Values>): Promise<ExecResult>;
	<const Values extends readonly CommandValue[]>(words: CheckedArguments<Values> & Values): Promise<ExecResult>;
}
