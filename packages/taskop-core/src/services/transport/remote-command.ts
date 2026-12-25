import { quoteShellArgument } from 'taskop-shell';
import type { RawShell } from 'taskop-shell';

export interface RemoteCommand {
	// the command as written in the task, with values already quoted: shown in logs and `--check`
	readonly script: string;
	readonly unescaped: boolean;
	// the script holds a secret: it goes to `bash -s` through stdin instead of the argv of `bash -c`
	readonly viaStdin?: boolean;
}

export const createRemoteCommand = (shell: RawShell, { viaStdin = false }: { viaStdin?: boolean } = {}): RemoteCommand => ({
	script: shell.text,
	unescaped: shell.unescaped,
	viaStdin: viaStdin ? true : undefined,
});

export const toStrictScript = (script: string): string => `set -euo pipefail; ${script}`;

// With a script on stdin the command itself has nothing to read: `input` and `viaStdin` exclude each other.
export const toBashStdinCommand = (become = false): string => `${become ? 'sudo -n ' : ''}bash -s`;

// The result is passed to ssh as a single argv element after `--`. The explicit bash makes the behaviour
// independent of the login shell, and `pipefail` makes failed pipelines fail.
// `become`: `sudo -n` fails at once instead of waiting for a password nobody can type.
export const toBashCommand = (script: string, become = false): string =>
	`${become ? 'sudo -n ' : ''}bash -c ${quoteShellArgument(toStrictScript(script))}`;
