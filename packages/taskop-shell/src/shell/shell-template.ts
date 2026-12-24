import { RawShell } from './raw-shell.ts';
import type { CheckedArguments, CommandValue } from './raw-shell.types.ts';
import { shellContextsAt } from './shell-context.ts';
import { bypassedOf, containsEscaped, containsUnescaped, formatValue, valueSource } from './shell-value.ts';
import { UnsafeInterpolationError } from './unsafe-interpolation-error.ts';

interface TemplateSource {
	readonly code: string;
	// where each checked value starts in `code` → its number in the template
	readonly positions: ReadonlyMap<number, number>;
}

const templateSource = (strings: TemplateStringsArray, values: readonly unknown[]): TemplateSource =>
	values.reduce<TemplateSource>(
		({ code, positions }, value, index) => {
			const source = valueSource(value);
			const start = code.length;

			return {
				code: `${code}${source.code}${strings[index + 1]}`,
				positions: new Map([...positions, ...source.offsets.map((offset): [number, number] => [start + offset, index + 1])]),
			};
		},
		{ code: strings[0], positions: new Map() },
	);

// The quoting of a value holds only where the code itself is parsed: not inside quotes, a comment or a heredoc.
const assertSafePositions = (strings: TemplateStringsArray, values: readonly unknown[]): void => {
	const { code, positions } = templateSource(strings, values);
	const contexts = shellContextsAt(code, new Set(positions.keys()));
	const [unsafe] = [...positions].flatMap(([offset, position]) => {
		const context = contexts.get(offset);

		return context === undefined || context === 'code' ? [] : [new UnsafeInterpolationError(position, context)];
	});

	if (unsafe !== undefined) {
		throw unsafe;
	}
};

const buildShell = (strings: TemplateStringsArray, ...values: readonly unknown[]): RawShell => {
	const text = values.reduce<string>(
		(command, value, index) => command + formatValue(value, index + 1) + strings[index + 1],
		strings[0],
	);

	assertSafePositions(strings, values);

	return new RawShell(text, values.some(containsUnescaped), values.flatMap(bypassedOf), values.some(containsEscaped));
};

/**
 * rawShell`cmd ${value}`: literals are code, values are quoted, so `*.commands.ts` builds commands as pure functions
 * and passes them to remote(ctx)`${command}`. A secret is rejected by the type;
 * a value that can't be an argument (`undefined`, an object, a string with NUL) throws `TypeError`;
 * a value inside quotes, a comment or a heredoc of the literal throws `UnsafeInterpolationError`.
 */
export const rawShell: <const Values extends readonly CommandValue[]>(
	strings: TemplateStringsArray,
	...values: CheckedArguments<Values>
) => RawShell = buildShell;

/**
 * Inserts shell code without escaping: remote(ctx)`echo ${raw('$HOME')}`. The result is marked as `unescaped`,
 * so logs show it. Only for code you wrote: an outside value here is an injection.
 */
export const raw = (text: string): RawShell => new RawShell(text, true);

/** Joins commands with `&&`: the first failed one stops the rest. */
export const joinCommands = (commands: readonly RawShell[]): RawShell => (
	commands.reduce((joined, command) => rawShell`${joined} && ${command}`)
);
