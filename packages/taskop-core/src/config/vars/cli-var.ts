import type { Static, TSchema } from 'typebox';

const parsers = new WeakMap<TSchema, (text: string) => unknown>();

// `--var` text for a composite type: numbers and booleans are converted from the schema by `Value.Convert`, an array
// or an object needs `parse` — `cliVar(Type.Array(Type.String()), (text) => text.split(','))`. Returns the same schema,
// so it wraps the outermost one: `cliVar(Type.Optional(…), parse)`, not `Type.Optional(cliVar(…))`.
export const cliVar = <Schema extends TSchema>(schema: Schema, parse: (text: string) => Static<Schema>): Schema => {
	parsers.set(schema, parse);

	return schema;
};

export const findCliVarParse = (schema: TSchema): ((text: string) => unknown) | undefined => parsers.get(schema);
