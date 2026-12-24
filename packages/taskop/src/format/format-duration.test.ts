import { describe, expect, it } from 'vitest';

import { formatDuration } from './format-duration.ts';

describe('formatDuration', () => {
	it.each([
		[0, '0ms'],
		[340, '340ms'],
		[999.9, '999ms'],
		[1000, '1.0s'],
		[4150, '4.1s'],
		[59_999, '59.9s'],
		[60_000, '1m 0s'],
		[72_400, '1m 12s'],
		[3_725_000, '62m 5s'],
	])('%d ms → %s', (durationMs, expected) => {
		expect(formatDuration(durationMs)).toBe(expected);
	});
});
