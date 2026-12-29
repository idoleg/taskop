import { quoteShellArgument, toScript } from 'taskop-shell';
import type { RawShell } from 'taskop-shell';

/** A command for a transport: `script` is what runs, `text` what people see of it. */
export interface TransportCommand {
	// the command as written in the task, with values quoted: logs, `--check`, errors, the rules of the fake transport
	readonly text: string;
	// what runs: the values in a prologue of variables, the code referring to them (`toScript`)
	readonly script: string;
	readonly unescaped: boolean;
	// the script holds a secret: it goes to `bash -s` through stdin instead of the argv of `bash -c`
	readonly viaStdin?: boolean;
}

/** The command a transport gets for a `RawShell`: its text for people and `toScript` of it to run. */
export const createTransportCommand = (shell: RawShell, options: { viaStdin?: boolean } = {}): TransportCommand => {
	const viaStdin = options.viaStdin === true ? true : undefined;

	return { text: shell.text, script: toScript(shell), unescaped: shell.unescaped, viaStdin };
};

export const toStrictScript = (script: string): string => `set -euo pipefail; ${script}`;

// With a script on stdin the command itself has nothing to read: `input` and `viaStdin` exclude each other.
export const toBashStdinCommand = (become = false): string => `${become ? 'sudo -n ' : ''}bash -s`;

// The result is passed to ssh as a single argv element after `--`. The explicit bash makes the behaviour
// independent of the login shell, and `pipefail` makes failed pipelines fail.
// `become`: `sudo -n` fails at once instead of waiting for a password nobody can type.
export const toBashCommand = (script: string, become = false): string =>
	`${become ? 'sudo -n ' : ''}bash -c ${quoteShellArgument(toStrictScript(script))}`;
