import type { ShellPart, ValueReference } from './raw-shell.types.ts';
import { checkShellParts } from './shell-check.ts';
import { quoteShellArgument } from './shell-quote.ts';

const textOf = (part: ShellPart): string => {
	if (part.kind === 'code') {
		return part.text;
	}

	return quoteShellArgument(part.kind === 'value' ? part.value : part.shell.text);
};

/**
 * Ready shell code: code parts and the string values between them. `text` shows it to people with every value quoted;
 * what runs is `toScript(shell)`, never `text`. The constructor checks where every value lands and throws
 * `UnsafeInterpolationError` where it can't vouch for it, so a hand-built one is checked like a template.
 * A code part goes in as code and is not marked `unescaped`: build commands with `rawShell` and `raw()` instead.
 */
export class RawShell {
	// for people: the console, the log, `--check`, errors; never run it
	readonly text: string;
	readonly parts: readonly ShellPart[];
	// one per value or script part, in their order: how `toScript` refers to it
	readonly references: readonly ValueReference[];
	// `true` if the code contains a fragment made without escaping, which is marked in logs
	readonly unescaped: boolean;

	// `positions`: the number of the template's `${}` of each value part, for the error
	public constructor(parts: readonly ShellPart[], unescaped: boolean, positions?: readonly number[]) {
		// a copy: the checked parts must stay the parts that run
		this.parts = Object.freeze(parts.map((part) => Object.freeze({ ...part })));
		this.unescaped = unescaped;
		this.text = this.parts.map(textOf).join('');
		this.references = Object.freeze(checkShellParts(this.parts, positions));
	}
}
