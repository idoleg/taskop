import { wrapText } from 'taskop-core/client';
import type { LogTable, LogTableCell, LogTableColumn } from 'taskop-core/client';

import { renderText } from '../messages/index.ts';

import { MinTableColumnWidth, MinTableLastColumnWidth, TableColumnGap } from './format.constants.ts';

// a tab or a line break would break the alignment
const cellText = (cell: LogTableCell | undefined): string => {
	const text = typeof cell === 'number' ? String(cell) : renderText(cell ?? '');

	return text.replaceAll(/\p{Cc}+/gu, ' ');
};

const cut = (text: string, width: number): string => (text.length > width ? `${text.slice(0, width - 1)}…` : text);

const pad = (text: string, width: number, column: LogTableColumn): string => (
	column.align === 'right' ? text.padStart(width) : text.padEnd(width)
);

//// Widths

const totalWidth = (widths: readonly number[]): number =>
	widths.reduce((sum, width) => sum + width, 0) + TableColumnGap.length * (widths.length - 1);

// the widest column that can still give up a character, except the last one
const findWidest = (widths: readonly number[], minimums: readonly number[]): number =>
	widths
		.slice(0, -1)
		.reduce((widest, width, index) => (width > minimums[index] && width > (widths[widest] ?? 0) ? index : widest), -1);

const shrinkWidest = (widths: readonly number[], minimums: readonly number[], maxWidth: number): readonly number[] => {
	const widest = findWidest(widths, minimums);

	if (totalWidth(widths) <= maxWidth || widest === -1) {
		return widths;
	}

	return shrinkWidest(widths.map((width, index) => (index === widest ? width - 1 : width)), minimums, maxWidth);
};

// The last column gives up its width first, down to MinTableLastColumnWidth, then the widest of the others are cut —
// not narrower than their header, so that a short column (`1.2 MB`) keeps its value and a long one gives way.
const fitWidths = (natural: readonly number[], header: readonly string[], maxWidth: number | undefined): readonly number[] => {
	if (maxWidth === undefined || totalWidth(natural) <= maxWidth) {
		return natural;
	}

	const last = natural.length - 1;
	const lastWidth = Math.max(Math.min(natural[last], MinTableLastColumnWidth), natural[last] - (totalWidth(natural) - maxWidth));
	const minimums = natural.map((width, index) => Math.min(width, Math.max(MinTableColumnWidth, header[index].length)));

	return shrinkWidest(natural.map((width, index) => (index === last ? lastWidth : width)), minimums, maxWidth);
};

//// Rows

const renderRow = (cells: readonly string[], widths: readonly number[], columns: readonly LogTableColumn[]): string[] => {
	const last = cells.length - 1;
	const leading = cells
		.slice(0, last)
		.map((text, index) => pad(cut(text, widths[index]), widths[index], columns[index]));
	const indent = ' '.repeat(totalWidth([...widths.slice(0, last), 0]));

	return wrapText(cells[last], widths[last]).map((part, index) => {
		const lastCell = pad(part, widths[last], columns[last]);

		return (index === 0 ? [...leading, lastCell].join(TableColumnGap) : `${indent}${lastCell}`).trimEnd();
	});
};

////

export interface FormattedTable {
	readonly header: readonly string[];
	readonly rows: readonly string[];
}

/**
 * Lays a table out in aligned columns, the header apart from the rows.
 * `maxWidth` — the columns left for the table in the terminal, `undefined` — no limit.
 */
export const formatTable = ({ columns, rows }: LogTable, maxWidth?: number): FormattedTable => {
	if (columns.length === 0) {
		return { header: [], rows: [] };
	}

	const header = columns.map((column) => cellText(column.label));
	const body = rows.map((row) => columns.map((column) => cellText(row[column.key])));
	const natural = columns.map((_, index) => Math.max(header[index].length, ...body.map((cells) => cells[index].length)));
	const widths = fitWidths(natural, header, maxWidth);

	return {
		header: renderRow(header, widths, columns),
		rows: body.flatMap((cells) => renderRow(cells, widths, columns)),
	};
};
