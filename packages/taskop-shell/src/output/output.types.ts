export type KeyValueSeparator = ':' | '=';

export interface KeyValueOptions {
	readonly separator?: KeyValueSeparator;
}

/**
 * `'\0'` — records end with NUL instead of a line break, so a value may hold any characters;
 * columns inside a record go through tabs (`find -printf '%m\t%p\0'`).
 */
export type RowSeparator = '\0' | '\t' | 'whitespace';

export interface ParseRowsOptions {
	readonly separator?: RowSeparator;
	readonly skipHeader?: boolean;
}
