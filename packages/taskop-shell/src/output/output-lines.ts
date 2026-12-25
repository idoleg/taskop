import { LineBreakPattern } from './output.constants.ts';

export const isBlank = (text: string): boolean => text.trim() === '';

/** Splits output into lines and drops the blank ones, for LF and CRLF alike. */
export const outputLines = (stdout: string): string[] => stdout.split(LineBreakPattern).filter((line) => !isBlank(line));
