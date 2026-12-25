import { RawShell } from './raw-shell.ts';
import type { CheckedArguments, CommandValue } from './raw-shell.types.ts';
import { containsUnescaped, templateParts } from './shell-value.ts';

const buildShell = (strings: readonly string[], values: readonly unknown[]): RawShell => {
	const { parts, positions } = templateParts(strings, values);

	return new RawShell(parts, values.some(containsUnescaped), positions);
};

/**
 * rawShell`cmd ${value}`: the text is code, each value is one word, passed as a variable by `toScript`; a secret is
 * rejected by the type. Throws `ShellArgumentError` for a value that can't be an argument and `UnsafeInterpolationError`
 * for a value in a place the check doesn't vouch for (single quotes, a comment, a quoted heredoc, backticks, arithmetic).
 */
export const rawShell: <const Values extends readonly CommandValue[]>(
	strings: TemplateStringsArray,
	...values: CheckedArguments<Values>
) => RawShell = (strings, ...values) => buildShell(strings, values);

/**
 * Inserts shell code without escaping: remote(ctx)`echo ${raw('$HOME')}`. The result is marked as `unescaped`,
 * so logs show it. Only for code you wrote: an outside value here is an injection.
 */
export const raw = (text: string): RawShell => new RawShell([{ kind: 'code', text }], true);

/** Joins commands with `&&`: the first failed one stops the rest. The joined code is checked once, as a whole. */
export const joinCommands = (commands: readonly RawShell[]): RawShell => (
	buildShell([...commands.map((_, index) => (index === 0 ? '' : ' && ')), ''], commands)
);
