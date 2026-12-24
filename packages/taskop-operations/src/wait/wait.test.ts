import { describe, expect, it } from 'vitest';

import { attemptsFor } from './wait.utils.ts';

describe('wait utils', () => {
	it('derives attempts from timeout and interval', () => {
		expect(attemptsFor(60_000, 1000)).toBe(60);
		expect(attemptsFor(500, 1000)).toBe(1);
		expect(attemptsFor(0, 0)).toBe(1);
	});
});
