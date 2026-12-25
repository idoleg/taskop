import { OutputFormatError, parseRows } from '../../output/index.ts';
import { rawShell } from '../../shell/index.ts';

import { outputNumber } from '../command.utils.ts';
import { defineCommand } from '../define-command.ts';

import type { DiskSpace } from './df.types.ts';

/** Total, used and available space of the filesystem containing a path. */
export const df = defineCommand({
	name: 'df',
	readOnly: true,
	build: (path: string) => rawShell`df -B1 --output=size,used,avail -- ${path}`,
	// a header, then the numbers in bytes
	parse: ({ stdout }): DiskSpace => {
		const row = parseRows(stdout, ['size', 'used', 'available'], { separator: 'whitespace', skipHeader: true }).at(-1);

		if (!row) {
			throw new OutputFormatError('shell.output.no-size-line', {});
		}

		return {
			totalBytes: outputNumber(row.size, 'size'),
			usedBytes: outputNumber(row.used, 'used'),
			availableBytes: outputNumber(row.available, 'avail'),
		};
	},
});
