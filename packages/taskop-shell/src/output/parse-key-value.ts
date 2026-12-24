import { outputLines } from './output-lines.ts';
import type { KeyValueOptions } from './output.types.ts';

const QuotedPattern = /^(["'])(.*)\1$/s;

const unquote = (value: string): string => value.replace(QuotedPattern, '$2');

/**
 * Every `key=value` line in the order of the output, repeats included. Takes the first separator, removes quotes;
 * lines without the separator and comments (`/etc/default/*`, `/etc/os-release`) are skipped.
 */
export const parseKeyValueEntries = (stdout: string, { separator = '=' }: KeyValueOptions = {}): [key: string, value: string][] => (
	outputLines(stdout)
		.filter((line) => line.includes(separator) && !line.trimStart().startsWith('#'))
		.map((line) => {
			const position = line.indexOf(separator);

			return [line.slice(0, position).trim(), unquote(line.slice(position + 1).trim())];
		})
);

/** `systemctl show`, `timedatectl show`, `/etc/os-release`: a repeated key keeps its last value. */
export const parseKeyValue = (stdout: string, options: KeyValueOptions = {}): Map<string, string> => (
	new Map(parseKeyValueEntries(stdout, options))
);

/** Blocks separated by a blank line: `systemctl show` of several units. */
export const parseKeyValueBlocks = (stdout: string, options: KeyValueOptions = {}): Map<string, string>[] => (
	stdout
		.split(/(?:\r?\n[ \t]*){2,}/)
		.map((block) => parseKeyValue(block, options))
		.filter((values) => values.size > 0)
);
