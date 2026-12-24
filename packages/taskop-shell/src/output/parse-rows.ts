import { OutputFormatError } from './output-format-error.ts';
import { isBlank } from './output-lines.ts';
import { LineBreakPattern } from './output.constants.ts';
import type { ParseRowsOptions, RowSeparator } from './output.types.ts';

interface Row {
	readonly text: string;
	readonly number: number;
}

// The last group takes the rest of the row: descriptions of units hold spaces.
const rowPattern = (separator: RowSeparator, columnCount: number): RegExp => (
	separator === 'whitespace'
		? new RegExp(`^\\s*${String.raw`(\S+)\s+`.repeat(columnCount - 1)}(.*?)\\s*$`, 's')
		: new RegExp(`^${String.raw`([^\t]*)\t`.repeat(columnCount - 1)}(.*)$`, 's')
);

const splitRows = (stdout: string, separator: RowSeparator): Row[] => (
	stdout
		.split(separator === '\0' ? '\0' : LineBreakPattern)
		.map((text, index) => ({ text, number: index + 1 }))
		.filter(({ text }) => !isBlank(text))
);

/**
 * Turns rows into objects by the names of the columns; the last column takes the rest of the row.
 * A row with fewer fields is `OutputFormatError` with its number, not its text: the format changed on the host.
 */
export const parseRows = <const Column extends string>(
	stdout: string,
	columns: readonly Column[],
	{ separator = '\t', skipHeader = false }: ParseRowsOptions = {},
): Record<Column, string>[] => {
	const pattern = rowPattern(separator, columns.length);

	return splitRows(stdout, separator)
		.slice(skipHeader ? 1 : 0)
		.map(({ text, number }) => {
			const fields = pattern.exec(text)?.slice(1);

			if (!fields || (separator === 'whitespace' && fields.at(-1) === '')) {
				throw new OutputFormatError('shell.output.few-fields', { line: number, columns: columns.length });
			}

			return Object.fromEntries(columns.map((column, index) => [column, fields[index]])) as Record<Column, string>;
		});
};
