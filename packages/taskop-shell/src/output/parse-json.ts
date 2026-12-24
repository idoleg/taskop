import type { Static, TSchema } from 'typebox';
import { Value } from 'typebox/value';

import { OutputFormatError } from './output-format-error.ts';
import { isBlank } from './output-lines.ts';
import { LineBreakPattern } from './output.constants.ts';

interface ParseJson {
	<Schema extends TSchema>(stdout: string, schema: Schema, options: { readonly lines: true }): Static<Schema>[];
	<Schema extends TSchema>(stdout: string, schema: Schema, options?: { readonly lines?: false }): Static<Schema>;
}

// Neither the text of `SyntaxError` nor the values go to the message: both quote the output.
const readJson = (text: string, line: number | undefined): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		throw new OutputFormatError('shell.output.not-json', { line });
	}
};

const describeErrors = (schema: TSchema, value: unknown): string => (
	Value.Errors(schema, value)
		.map(({ instancePath, message }) => `${instancePath === '' ? '/' : instancePath}: ${message}`)
		.join('; ')
);

// `line` — of JSON Lines
const parseValue = (text: string, schema: TSchema, line?: number): unknown => {
	const value = readJson(text, line);

	try {
		return Value.Parse(schema, value);
	} catch {
		throw new OutputFormatError('shell.output.schema', { line, errors: describeErrors(schema, value) });
	}
};

const parseLines = (stdout: string, schema: TSchema): unknown[] => (
	stdout
		.split(LineBreakPattern)
		.map((line, index) => ({ line, number: index + 1 }))
		.filter(({ line }) => !isBlank(line))
		.map(({ line, number }) => parseValue(line, schema, number))
);

/**
 * Parses JSON, or JSON Lines with `lines: true`, by a TypeBox schema: a typed result instead of a silent `undefined`
 * when the format changed on the host. A mismatch is `OutputFormatError` with paths and expected types, without values.
 */
export const parseJson = ((stdout: string, schema: TSchema, options: { readonly lines?: boolean } = {}): unknown => (
	options.lines ? parseLines(stdout, schema) : parseValue(stdout, schema)
)) as ParseJson;
