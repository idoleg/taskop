import type { RawShell } from './raw-shell.ts';

/** A whole command as one argument of another: what `scriptArgument` gives, a template turns it into a `script` part. */
export class ShellScriptArgument {
	readonly shell: RawShell;

	public constructor(shell: RawShell) {
		this.shell = shell;
	}
}

/**
 * A command passed to another shell as one argument: rawShell`su deploy -c ${scriptArgument(inner)}`. That shell gets
 * `toScript(inner)` with its own prologue, so the values of `inner` stay data there too; the text shows `inner.text`
 * quoted. Never pass `inner.text` instead: that is the text for people, and the inner shell would parse its values.
 */
export const scriptArgument = (shell: RawShell): ShellScriptArgument => new ShellScriptArgument(shell);
