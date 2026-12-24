import type { RawShell } from '../shell/index.ts';

/** What a finished command gave; the same fields as `ExecResult` of the core. */
export interface CommandOutput {
	readonly stdout: string;
	readonly stderr: string;
	readonly exitCode: number;
}

export interface CommandDefinition<Args, Result, ReadOnly extends boolean> {
	// shown in errors, logs and the console instead of the script
	readonly name: string;
	// `true`: runs in `--check` and preflight; `false`: `--check` skips it
	readonly readOnly: ReadOnly;
	// third-party programs it needs on the host, beyond the base system: checked before the first run
	readonly programs?: readonly string[];
	// the codes that are an answer and not a failure, `[0]` by default
	readonly exitCodes?: readonly number[];
	// the output of a successful run is hidden in the console
	readonly quiet?: boolean;
	// stdout goes only to the result: no events, no log, not in errors
	readonly secretStdout?: boolean;
	// the first words of every script of the command, for `matches`; `name` by default, set it when they differ
	readonly signature?: string;
	readonly build: (args: Args) => RawShell;
	readonly parse?: (output: CommandOutput, args: Args) => Result;
}

/** A command with its defaults filled in: how to call it, how to read the answer, what it needs on the host. */
export type Command<Args = never, Result = unknown, ReadOnly extends boolean = boolean> = Readonly<
	Required<Omit<CommandDefinition<Args, Result, ReadOnly>, 'parse'>>
	& { parse: (output: CommandOutput, args: Args) => Result }
>;
