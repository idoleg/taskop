import { quoteShellArgument } from 'taskop-shell';

import { assertHostContext } from '../../context/index.ts';
import { createStepResult, IgnoredFailure, PreflightMutationError, runStep, startCommand } from '../../execution/index.ts';
import { SyncError } from '../../services/index.ts';
import { errorMessage } from '../../shared/index.ts';

import type { HostContext, HostServices } from '../../context/index.ts';
import type { StepResult } from '../../execution/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';

export interface RsyncOptions {
	readonly localDirectory: string;
	readonly remoteDirectory: string;
	readonly delete?: boolean;
	readonly exclude?: readonly string[];
	// `--dry-run`: read-only, runs in `--check` and preflight
	readonly dryRun?: boolean;
	readonly ignoreErrors?: boolean;
}

export interface RsyncResult extends StepResult {
	// `rsync --itemize-changes` lines; empty — nothing changed
	readonly changes: readonly string[];
}

// Shown in events and logs: the real argv is built by the transport with the ssh options of the host.
const describeRsync = (hostName: string, options: RsyncOptions): string =>
	[
		'rsync -az --itemize-changes',
		...(options.delete ? ['--delete'] : []),
		...(options.dryRun ? ['--dry-run'] : []),
		...(options.exclude ?? []).map((pattern) => `--exclude ${quoteShellArgument(pattern)}`),
		'--',
		quoteShellArgument(`${options.localDirectory}/`),
		quoteShellArgument(`${hostName}:${options.remoteDirectory}/`),
	].join(' ');

// A directory through rsync: the step is `changed` only if rsync reported changes.
// Operations have no access to the transport, so `file(ctx).rsync` is built on this function.
export const rsync = definePrimitiveFunction(async (
	ctx: HostContext,
	services: HostServices,
	options: RsyncOptions,
): Promise<RsyncResult> => {
	assertHostContext(ctx, 'rsync');

	const readOnly = options.dryRun ?? false;
	const command = describeRsync(ctx.host.name, options);
	const { transport } = services;

	if (ctx.kind === 'preflight' && !readOnly) {
		throw new PreflightMutationError(command, 'preflight');
	}

	return runStep(services, {
		name: command,
		ignoreErrors: options.ignoreErrors,
		ignored: () => ({ ...IgnoredFailure, changes: [] }),
		run: async (stepId) => {
			if (ctx.mode.check && !readOnly) {
				return { ...createStepResult('would-change'), changes: [] };
			}

			const started = startCommand(services, { stepId, command, readOnly });

			try {
				const { changes } = await transport.sync(options.localDirectory, options.remoteDirectory, {
					delete: options.delete,
					dryRun: options.dryRun,
					exclude: options.exclude,
					signal: ctx.signal,
				});

				changes.forEach((line) => started.output('stdout', line, readOnly));
				started.finish(0);

				return { ...createStepResult(!readOnly && changes.length > 0 ? 'changed' : 'ok'), changes };
			} catch (error) {
				const { aborted } = ctx.signal;

				// the console shows what rsync said, not the code of the error
				started.output('stderr', error instanceof SyncError ? error.details.stderr : errorMessage(error), false);
				started.finish(aborted ? null : 1, aborted ? 'aborted' : undefined);

				throw error;
			}
		},
	});
});
