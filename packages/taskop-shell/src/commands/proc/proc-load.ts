import { outputLines, parseKeyValue } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { outputNumber } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

import type { Load } from './proc.types.ts';

// `8039716 kB`
const kilobytes = (memory: ReadonlyMap<string, string>, name: string): number => (
	outputNumber(memory.get(name)?.replace(/\s*kB$/, ''), name)
);

/** The load average and the memory available. */
export const procLoad = defineCommand({
	name: 'load',
	readOnly: true,
	signature: 'cat /proc/loadavg',
	build: () => rawShell`cat /proc/loadavg && grep -E '^(MemTotal|MemAvailable):' /proc/meminfo`,
	// `0.52 0.58 0.59 1/345 12345`, then `MemTotal:  8039716 kB` and `MemAvailable:  5123456 kB`
	parse: ({ stdout }): Load => {
		const [loadLine = '', ...memoryLines] = outputLines(stdout);
		const [one, five, fifteen] = loadLine.trim().split(/\s+/);
		const memory = parseKeyValue(memoryLines.join('\n'), { separator: ':' });
		const totalBytes = kilobytes(memory, 'MemTotal') * 1024;
		const availableBytes = kilobytes(memory, 'MemAvailable') * 1024;

		return {
			average: {
				one: outputNumber(one, 'loadavg 1'),
				five: outputNumber(five, 'loadavg 5'),
				fifteen: outputNumber(fifteen, 'loadavg 15'),
			},
			memory: { totalBytes, availableBytes, availablePercent: totalBytes > 0 ? (availableBytes / totalBytes) * 100 : 0 },
		};
	},
});
