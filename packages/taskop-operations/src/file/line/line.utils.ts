import { joinLines, splitLines } from '../file.utils.ts';

import type { FileLineOptions } from './line.types.ts';

// `g` and `y` make `test` remember `lastIndex` between lines, so they are dropped.
const toMatcher = (line: string, match: RegExp | undefined): ((candidate: string) => boolean) => {
	if (!match) {
		return (candidate) => candidate === line;
	}

	const pattern = new RegExp(match.source, match.flags.replace(/[gy]/g, ''));

	return (candidate) => pattern.test(candidate);
};

// The content as it should be; the same string when nothing has to change, so the caller can compare.
export const applyLine = (content: string, { line, match, state = 'present' }: Omit<FileLineOptions, 'path'>): string => {
	const lines = splitLines(content);
	const matches = toMatcher(line, match);

	if (state === 'absent') {
		const kept = lines.filter((candidate) => !matches(candidate));

		return kept.length === lines.length ? content : joinLines(kept);
	}

	const index = lines.findLastIndex(matches);

	if (index === -1) {
		return joinLines([...lines, line]);
	}

	return lines[index] === line ? content : joinLines(lines.with(index, line));
};
