import { describe, expect, it } from 'vitest';

import { createLineSplitter } from './line-splitter.ts';

const split = (chunks: readonly string[]): string[] => {
	const lines: string[] = [];
	const splitter = createLineSplitter((line) => lines.push(line));

	chunks.forEach((chunk) => splitter.write(chunk));
	splitter.flush();

	return lines;
};

describe('createLineSplitter', () => {
	it('emits complete lines only and keeps the rest until the next chunk', () => {
		const lines: string[] = [];
		const splitter = createLineSplitter((line) => lines.push(line));

		splitter.write('Setting up u');
		expect(lines).toEqual([]);

		splitter.write('fw\nProcessing');
		expect(lines).toEqual(['Setting up ufw']);
	});

	it('flushes an incomplete last line', () => {
		expect(split(['done\nno newline at the end'])).toEqual(['done', 'no newline at the end']);
	});

	it('keeps empty lines and strips CR of CRLF', () => {
		expect(split(['a\r\n\r\nb\n'])).toEqual(['a', '', 'b']);
	});

	it('emits nothing for empty output', () => {
		expect(split([''])).toEqual([]);
	});
});
