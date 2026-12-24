import type { RawShell } from './raw-shell.ts';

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

export type CommandScalar = number | RawShell | string;

/** What a command template takes; an array expands into several quoted arguments. */
export type CommandValue = CommandScalar | readonly CommandScalar[];
