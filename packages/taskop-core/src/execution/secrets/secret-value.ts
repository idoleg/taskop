import type { NotAnArgument } from 'taskop-shell';
import { Type } from 'typebox';
import type { TUnsafe } from 'typebox';

// Not exported: a secrets source cannot brand an unmasked string as `SecretValue` by itself.
declare const secretValueBrand: unique symbol;

// Still a `string` wherever one is expected (`input`, `env`, `file.content`), but not a command argument.
export type SecretValue = string & NotAnArgument & { readonly [secretValueBrand]: true };

// Strings are not weakly held: values stay for the life of the process, which is one run of the CLI.
const branded = new Set<string>();

// The only caller is `maskSecret`, which registers the value in the masker first.
export const brandSecretValue = (value: string): SecretValue => {
	branded.add(value);

	return value as SecretValue;
};

export const isSecretValue = (value: unknown): value is SecretValue => typeof value === 'string' && branded.has(value);

// A declared var that must be a secret: a plain string in the config or a host is an error — it would not be masked.
export const SecretValueSchema = Type.Refine(
	Type.String(),
	isSecretValue,
	() => 'not a SecretValue: the value must come through maskSecret (a var function that reads the secret)',
) as unknown as TUnsafe<SecretValue>;
