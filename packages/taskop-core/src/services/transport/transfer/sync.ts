import { TaskopError } from 'taskop-shell/errors';

import type { CoreThrownErrorDetails } from '../../../shared/index.ts';
import type { ProcessRunner } from '../process/index.ts';
import type { CommandResult, SyncOptions, SyncResult } from '../transport.types.ts';

export interface RsyncTarget {
	readonly destination: string;
	// `-e` value; absent for a local copy
	readonly remoteShell?: string;
	// `--rsync-path`: `sudo -n rsync` with `become`
	readonly rsyncPath?: string;
}

/** `rsync` failed: its stderr is in the details. */
export class SyncError extends TaskopError<'core.sync.failed', CoreThrownErrorDetails['core.sync.failed']> {
	public constructor(localDirectory: string, destination: string, result: CommandResult, options?: ErrorOptions) {
		super('core.sync.failed', { localDirectory, destination, stderr: result.stderr.trim(), exitCode: result.exitCode }, options);
	}
}

const withTrailingSlash = (directory: string): string => (directory.endsWith('/') ? directory : `${directory}/`);

// Trailing slashes copy the contents of the local directory into the target one, not the directory itself.
export const buildRsyncArguments = (localDirectory: string, target: RsyncTarget, options: SyncOptions = {}): string[] => [
	'-az',
	'--itemize-changes',
	...(options.delete ? ['--delete'] : []),
	...(options.dryRun ? ['--dry-run'] : []),
	...(options.exclude ?? []).flatMap((pattern) => ['--exclude', pattern]),
	...(target.remoteShell ? ['-e', target.remoteShell] : []),
	...(target.rsyncPath ? ['--rsync-path', target.rsyncPath] : []),
	// a relative directory may start with `-`
	'--',
	withTrailingSlash(localDirectory),
	withTrailingSlash(target.destination),
];

export const parseItemizedChanges = (stdout: string): string[] => stdout.split('\n').filter((line) => line.trim() !== '');

export const syncViaRsync = async (
	runProcess: ProcessRunner,
	localDirectory: string,
	target: RsyncTarget,
	options: SyncOptions = {},
): Promise<SyncResult> => {
	const result = await runProcess('rsync', buildRsyncArguments(localDirectory, target, options), { signal: options.signal });

	if (result.exitCode !== 0) {
		// stopped by the signal: its reason is the cause, `ContextExpiredError` when the task had ended
		const reason: unknown = options.signal?.reason;
		const errorOptions = result.stopReason === 'aborted' && options.signal?.aborted ? { cause: reason } : undefined;

		throw new SyncError(localDirectory, target.destination, result, errorOptions);
	}

	return { changes: parseItemizedChanges(result.stdout) };
};
