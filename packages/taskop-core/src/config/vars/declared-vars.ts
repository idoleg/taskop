import { errorText } from 'taskop-shell/errors';
import type { TaskopText } from 'taskop-shell/errors';
import { Type } from 'typebox';
import type { TSchema } from 'typebox';
import { Value } from 'typebox/value';

import type { VarsRecord } from '../../context/index.ts';
import type { VarLevel, VarOwnerKind, VarProblem } from '../../shared/index.ts';
import type { VarSchemas } from '../define/index.ts';

import { findCliVarParse } from './cli-var.ts';

export type { VarLevel, VarOwnerKind, VarProblem, VarProblemParams } from '../../shared/index.ts';

export interface VarSources {
	// definitions before the run (functions not called yet) or resolved values
	readonly config: VarsRecord;
	readonly host: VarsRecord;
	readonly cli: Readonly<Record<string, string>>;
}

// `missing` — nobody sets a required var; `cli-parse` — `--var` text is not a value of the schema
export type DeclaredVarReason = 'cli-parse' | 'invalid' | 'missing';

export interface DeclaredVarError {
	readonly key: string;
	// `undefined` — nobody sets a required var
	readonly level?: VarLevel;
	readonly reason: DeclaredVarReason;
	// inside the value of the var: `/0/port`
	readonly path?: string;
	readonly detail?: TaskopText;
}

// Who declares the vars; a var error is told by them, not by the host alone.
export interface VarOwner {
	readonly ownerKind: VarOwnerKind;
	readonly owner: string;
}

export interface CollectedVars {
	readonly values: VarsRecord;
	readonly sources: Readonly<Record<string, VarLevel>>;
	// set by a function: checked once it is resolved, while connecting
	readonly pendingKeys: readonly string[];
	readonly errors: readonly DeclaredVarError[];
}

// `--var` text into a value of the schema: `cliVar` parses it itself, numbers and booleans come from `Value.Convert`.
export const convertCliVar = (schema: TSchema, text: string): unknown => {
	const parse = findCliVarParse(schema);

	return parse ? parse(text) : Value.Convert(schema, text);
};

const pointerSegments = (pointer: string): string[] =>
	pointer
		.split('/')
		.slice(1)
		.map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));

type ValueError = ReturnType<typeof Value.Errors>[number];

interface RequiredParams {
	readonly requiredProperties?: readonly string[];
}

// The first segment of the path is the var, the rest is inside its value.
const describeError = (error: ValueError, sources: Readonly<Record<string, VarLevel>>): DeclaredVarError[] => {
	if (error.keyword === 'required') {
		const missing = (error.params as RequiredParams).requiredProperties ?? [];

		return missing.map((key) => ({ key, level: undefined, reason: 'missing' }));
	}

	const [key = '', ...path] = pointerSegments(error.instancePath);
	let where: string | undefined;

	if (path.length > 0) {
		where = `/${path.join('/')}`;
	}

	return [{ key, level: sources[key], reason: 'invalid', path: where, detail: error.message }];
};

// In the order the vars are declared, whatever order TypeBox reports them in.
const describeErrors = (
	schemas: VarSchemas,
	values: VarsRecord,
	sources: Readonly<Record<string, VarLevel>>,
): DeclaredVarError[] => {
	const keys = Object.keys(schemas);

	return Value.Errors(Type.Object(schemas), values)
		.flatMap((error) => describeError(error, sources))
		.toSorted((left, right) => keys.indexOf(left.key) - keys.indexOf(right.key));
};

interface PickedValue {
	readonly value: unknown;
	// `undefined` — no level sets the var
	readonly source: VarLevel | undefined;
}

const pickValue = (key: string, schema: TSchema, sources: VarSources): PickedValue => {
	if (Object.hasOwn(sources.cli, key)) {
		return { value: convertCliVar(schema, sources.cli[key]), source: 'cli' };
	}

	if (sources.host[key] !== undefined) {
		return { value: sources.host[key], source: 'host' };
	}

	if (sources.config[key] !== undefined) {
		return { value: sources.config[key], source: 'config' };
	}

	const fallback: unknown = Value.Default(schema, undefined);

	if (fallback === undefined) {
		return { value: undefined, source: undefined };
	}

	return { value: fallback, source: 'default' };
};

// The declared vars of one task or check on one host: the default of the schema < the config < the host < `--var`.
// A function value is left for later (`pendingKeys`); everything else is checked against its schema now.
export const collectDeclaredVars = (schemas: VarSchemas, sources: VarSources): CollectedVars => {
	const values: Record<string, unknown> = {};
	const picked: Record<string, VarLevel> = {};
	const pendingKeys: string[] = [];
	const errors: DeclaredVarError[] = [];

	Object.entries(schemas).forEach(([key, schema]) => {
		try {
			const { value, source } = pickValue(key, schema, sources);

			if (source !== undefined) {
				picked[key] = source;
			}

			if (typeof value === 'function') {
				pendingKeys.push(key);
			} else if (value !== undefined) {
				values[key] = value;
			}
		} catch (error) {
			errors.push({ key, level: 'cli', reason: 'cli-parse', detail: errorText(error) });
		}
	});

	const failedKeys = new Set(errors.map((error) => error.key));
	const checkedEntries = Object.entries(schemas)
		.filter(([key]) => !pendingKeys.includes(key) && !failedKeys.has(key));
	const checked = Object.fromEntries(checkedEntries);

	return {
		values: Object.freeze(values),
		sources: picked,
		pendingKeys,
		errors: [...errors, ...describeErrors(checked, values, picked)],
	};
};

const ProblemCodes: Readonly<Record<DeclaredVarReason, VarProblem['code']>> = {
	'cli-parse': 'core.vars.cli-parse',
	'invalid': 'core.vars.invalid',
	'missing': 'core.vars.missing',
};

/** A var error of the owner on the host as data; a `--var` error is the same on every host, so it names none. */
export const toVarProblem = ({ ownerKind, owner }: VarOwner, hostName: string | undefined, error: DeclaredVarError): VarProblem => {
	const { key, level, reason, path, detail } = error;
	const problemHostName = level === 'cli' ? undefined : hostName;

	return { code: ProblemCodes[reason], params: { key, level, ownerKind, owner, hostName: problemHostName, path, detail } };
};
