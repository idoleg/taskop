import type { Colors } from './console-theme.types.ts';

export interface VarRow {
	readonly key: string;
	readonly value: string;
	// where the value comes from
	readonly source: string;
	// replaced by a level that wins, so the row is struck out
	readonly overridden?: boolean;
}

/** Vars in columns `key  value  source`: in the plan of a run and in `taskop vars`. */
export const formatVarRows = (rows: readonly VarRow[], indent: string, colors: Colors): string[] => {
	const keyWidth = Math.max(0, ...rows.map((row) => row.key.length));
	const valueWidth = Math.max(0, ...rows.map((row) => row.value.length));

	return rows.map(({
		key,
		value,
		source,
		overridden = false,
	}) => {
		const line = `${indent}${key.padEnd(keyWidth)}  ${value.padEnd(valueWidth)}  ${colors.dim(source)}`;

		return overridden ? colors.dim(colors.strikethrough(line)) : line;
	});
};
