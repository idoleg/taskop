import { RawShell } from './raw-shell.ts';
import type { CheckedArguments, CommandValue } from './raw-shell.types.ts';
import { ShellArgumentError } from './shell-argument-error.ts';
import { containsUnescaped, templateParts } from './shell-value.ts';

const buildShell = (strings: readonly string[], values: readonly unknown[]): RawShell => {
	const { parts, positions } = templateParts(strings, values);

	return new RawShell(parts, values.some(containsUnescaped), positions);
};

// The strings of a template around the items of an array: nothing but a space between two of them.
const separatorsOf = (items: readonly unknown[]): readonly string[] => ['', ...items.slice(1).map(() => ' '), ''];

/** A command as a template or as an array of its words. A secret is rejected by the type. */
export interface RawShellBuilder {
	<const Values extends readonly CommandValue[]>(strings: TemplateStringsArray, ...values: CheckedArguments<Values>): RawShell;
	<const Values extends readonly CommandValue[]>(words: CheckedArguments<Values> & Values): RawShell;
}

/**
 * rawShell`cmd ${value}`: the text is code, each value is one word, passed as a variable by `toScript`.
 * rawShell(['cmd', value]): no code at all, every string is one word, like the array form of `CMD` in a Dockerfile.
 * Throws `ShellArgumentError` for a value that can't be an argument or an empty array, `UnsafeInterpolationError` for
 * a value where it doesn't work (single quotes, a comment, a heredoc, arithmetic, after `\` or `$`).
 */
export const rawShell: RawShellBuilder = (source: TemplateStringsArray | readonly unknown[], ...values: readonly unknown[]): RawShell => {
	if ('raw' in source) {
		return buildShell(source, values);
	}

	if (source.length === 0) {
		throw new ShellArgumentError('shell.command.empty', {});
	}

	return buildShell(separatorsOf(source), source);
};

/**
 * Inserts shell code without escaping: remote(ctx)`echo ${raw('$HOME')}`. The result is marked as `unescaped`,
 * so logs show it. Only for code you wrote: an outside value here is an injection.
 */
export const raw = (text: string): RawShell => new RawShell([{ kind: 'code', text }], true);

/** Joins commands with `&&`: the first failed one stops the rest. The joined code is checked once, as a whole. */
export const joinCommands = (commands: readonly RawShell[]): RawShell => (
	buildShell([...commands.map((_, index) => (index === 0 ? '' : ' && ')), ''], commands)
);
