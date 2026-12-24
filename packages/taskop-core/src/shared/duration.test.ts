import { describe, expect, it } from 'vitest';

import { parseDuration } from './duration.ts';

describe('parseDuration', () => {
	it.each([
		['250ms', 250],
		['30s', 30_000],
		['5m', 300_000],
		['1.5h', 5_400_000],
		[1200, 1200],
	])('%s → %d ms', (duration, expected) => {
		expect(parseDuration(duration)).toBe(expected);
	});

	it.each(['5', '5 minutes', '-1s', '', 'm', -1, Number.NaN])('rejects %s', (duration) => {
		expect(() => parseDuration(duration))
			.toThrow(expect.objectContaining({ code: 'core.duration.invalid', details: { value: String(duration) } }));
	});
});
