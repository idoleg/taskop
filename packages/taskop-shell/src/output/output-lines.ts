import { LineBreakPattern } from './output.constants.ts';

export const isBlank = (text: string): boolean => text.trim() === '';

/** The lines of an output without the blank ones, for LF and CRLF alike. */
export const outputLines = (stdout: string): string[] => stdout.split(LineBreakPattern).filter((line) => !isBlank(line));
