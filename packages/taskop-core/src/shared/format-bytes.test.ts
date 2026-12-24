import { describe, expect, it } from 'vitest';

import { formatBytes } from './format-bytes.ts';

describe('formatBytes', () => {
	it.each([
		[0, '0 B'],
		[512, '512 B'],
		[1023, '1023 B'],
		[1024, '1.0 KB'],
		[1536, '1.5 KB'],
		[1024 ** 2 - 1, '1.0 MB'],
		[981_989_939, '936.5 MB'],
		[1_086_709_878, '1.0 GB'],
		[5 * 1024 ** 5, '5120.0 TB'],
	])('%d bytes — %s', (bytes, expected) => {
		expect(formatBytes(bytes)).toBe(expected);
	});
});
