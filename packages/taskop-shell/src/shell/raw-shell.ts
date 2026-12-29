import type { ShellPart } from './raw-shell.types.ts';
import { checkShellParts } from './shell-check.ts';
import { quoteShellArgument } from './shell-quote.ts';

const textOf = (part: ShellPart): string => (part.kind === 'code' ? part.text : quoteShellArgument(part.value));

/**
 * Ready shell code: code parts and the string values between them. `text` shows it to people with every value quoted;
 * what runs is `toScript(shell)`, never `text`. The constructor checks where every value lands and throws
 * `UnsafeInterpolationError` where a value doesn't work, so a hand-built one is checked like a template.
 * A code part goes in as code and is not marked `unescaped`: build commands with `rawShell` and `raw()` instead.
 */
export class RawShell {
	// for people: the console, the log, `--check`, errors; never run it
	readonly text: string;
	readonly parts: readonly ShellPart[];
	// `true` if the code contains a fragment made without escaping, which is marked in logs
	readonly unescaped: boolean;

	// `positions`: the number of the template's `${}` of each value part, for the error
	public constructor(parts: readonly ShellPart[], unescaped: boolean, positions?: readonly number[]) {
		// a copy: the checked parts must stay the parts that run
		this.parts = Object.freeze(parts.map((part) => Object.freeze({ ...part })));
		this.unescaped = unescaped;
		this.text = this.parts.map(textOf).join('');
		checkShellParts(this.parts, positions);
	}
}
