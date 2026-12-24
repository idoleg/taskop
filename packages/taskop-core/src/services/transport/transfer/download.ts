import { createHash } from 'node:crypto';

import type { ProcessOptions, ProcessRunner } from '../process/index.ts';
import type { TransportDownloadResult } from '../transport.types.ts';

type DownloadProcessOptions = Omit<ProcessOptions, 'onStdoutChunk' | 'stdoutFile'>;

export const downloadViaProcess = async (
	run: ProcessRunner,
	command: string,
	args: readonly string[],
	localPath: string,
	options?: DownloadProcessOptions,
): Promise<TransportDownloadResult> => {
	const hash = createHash('sha256');
	let bytes = 0;
	const result = await run(command, args, {
		...options,
		stdoutFile: localPath,
		onStdoutChunk: (chunk) => {
			bytes += chunk.length;
			hash.update(chunk);
		},
	});

	return {
		bytes,
		sha256: hash.digest('hex'),
		exitCode: result.exitCode,
		stderr: result.stderr,
		...(result.stopReason ? { stopReason: result.stopReason } : {}),
	};
};
