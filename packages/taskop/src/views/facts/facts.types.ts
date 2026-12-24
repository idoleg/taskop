export type FactRow = readonly [string, string];

// A group is its rows of `label  value`, or lines drawn already (the table of interfaces) followed by rows.
export interface FactGroup {
	readonly title: string;
	readonly lines?: readonly string[];
	readonly rows: readonly FactRow[];
}
