import type { Paint } from './console-theme.types.ts';

/**
 * The gap between a term and its description in a column, filled with dots like a table of contents: ` ..... `.
 * `padding` — how far the term is from the longest one; the result is always `padding + 2` wide,
 * and the longest term keeps just the gap of two spaces.
 */
export const formatLeader = (padding: number, paintDots: Paint): string => (
	padding === 0 ? '  ' : ` ${paintDots('.'.repeat(padding))} `
);
