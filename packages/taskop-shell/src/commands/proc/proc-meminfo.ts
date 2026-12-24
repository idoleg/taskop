import { parseKeyValue } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { outputNumber } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

import type { Meminfo } from './proc.types.ts';

// `MemTotal:        8124516 kB`
const bytesOf = (values: ReadonlyMap<string, string>, name: string): number => (
	outputNumber(values.get(name)?.replace(/\s*kB$/, ''), name) * 1024
);

/** The memory of the host and its swap, in bytes. */
export const procMeminfo = defineCommand({
	name: 'meminfo',
	readOnly: true,
	signature: 'cat /proc/meminfo',
	build: () => rawShell`cat /proc/meminfo`,
	parse: ({ stdout }): Meminfo => {
		const values = parseKeyValue(stdout, { separator: ':' });

		return {
			totalBytes: bytesOf(values, 'MemTotal'),
			availableBytes: bytesOf(values, 'MemAvailable'),
			swapTotalBytes: bytesOf(values, 'SwapTotal'),
		};
	},
});
