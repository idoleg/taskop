import type { RawShell } from './raw-shell.ts';
import type { ShellScriptArgument } from './script-argument.ts';

declare const notAnArgument: unique symbol;

/**
 * A value that must never become a command argument. The shell layer knows only the label:
 * who sets it decides what such values are (`SecretValue` of the core).
 */
export type NotAnArgument = { readonly [notAnArgument]: true };

/**
 * Rejects a labelled value, a union with one and an array that may hold one.
 * Not distributive: a distributive one would let `string | SecretValue` pass as `string`
 * and would turn a plain array literal into a union of tuples.
 */
export type CheckedArgument<Value> = [Extract<Value, NotAnArgument>] extends [never]
	? (Value extends readonly (infer Item)[] ? ([Extract<Item, NotAnArgument>] extends [never] ? Value : never) : Value)
	: never;

export type CheckedArguments<Values extends readonly unknown[]> = { [Index in keyof Values]: CheckedArgument<Values[Index]> };

export type CommandScalar = number | RawShell | ShellScriptArgument | string;

/** Code as written: a template's literal text, a number, `raw()`. Goes into both renderings as it is. */
export interface ShellCodePart {
	readonly kind: 'code';
	readonly text: string;
}

/**
 * A string value: quoted in `text`, a reference to a variable of the prologue in `toScript`.
 * `bypassed` — put in through an explicit bypass of the secret check (`unsafeSecretArg` of the core).
 */
export interface ShellValuePart {
	readonly kind: 'value';
	readonly value: string;
	readonly bypassed: boolean;
}

/**
 * A command passed as one argument (`scriptArgument`): quoted `shell.text` in `text`; in `toScript` a value like any
 * other, holding `toScript(shell)` with its own prologue. Its parts are not spread: they run in another shell.
 */
export interface ShellScriptPart {
	readonly kind: 'script';
	readonly shell: RawShell;
}

/** A piece of a `RawShell`: the parts of a nested one are spread into the outer one, so the list is flat. */
export type ShellPart = ShellCodePart | ShellScriptPart | ShellValuePart;

/**
 * How `toScript` refers to a value or a script part: `word` as `${__tqN+"$__tqN"}`, exact wherever a word is read;
 * `heredoc` as `${__tqN}`, inside the body of an unquoted heredoc.
 */
export type ValueReference = 'heredoc' | 'word';

/** What a command template takes; an array expands into several quoted arguments. */
export type CommandValue = CommandScalar | readonly CommandScalar[];
