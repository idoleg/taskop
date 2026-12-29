import { randomBytes } from 'node:crypto';
import { mkdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';

import type { RawShell } from 'taskop-shell';

import { assertContextActive, assertHostContext } from '../../context/index.ts';
import {
	abortCause,
	CommandFailedError,
	createStepResult,
	PreflightMutationError,
	runStep,
	startCommand,
} from '../../execution/index.ts';
import { createTransportCommand } from '../../services/index.ts';
import { errorMessage } from '../../shared/index.ts';

import type { ChangeContext, HostServices } from '../../context/index.ts';
import type { StepResult } from '../../execution/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';

export interface DownloadOptions {
	readonly command: RawShell;
	readonly localPath: string;
	// the step and the console line instead of `download <localPath>`; the command is shown with `--verbose`
	readonly name?: string;
	// runs on the complete temporary file; a throw leaves `localPath` as it was
	readonly validate?: (temporaryPath: string) => Promise<void>;
}

export interface DownloadResult extends StepResult {
	readonly bytes?: number;
	readonly sha256?: string;
}

export const download = definePrimitiveFunction(async (
	ctx: ChangeContext,
	services: HostServices,
	{ command, localPath, name = `download ${localPath}`, validate }: DownloadOptions,
): Promise<DownloadResult> => {
	assertHostContext(ctx, 'download');
	assertContextActive(ctx);

	const displayCommand = services.masker.mask(command.text);

	// types already forbid it; this guards JS callers
	const kind: string = ctx.kind;

	if (kind === 'preflight') {
		throw new PreflightMutationError(displayCommand, 'preflight');
	}

	// unique, so two downloads to the same path don't write into one temporary file
	const temporaryPath = `${localPath}.${randomBytes(4).toString('hex')}.part`;

	return runStep(services, {
		name,
		ignored: () => createStepResult('failed'),
		run: async (stepId) => {
			if (ctx.mode.check) {
				return createStepResult('would-change');
			}

			await mkdir(path.dirname(localPath), { recursive: true });

			const started = startCommand(services, {
				stepId,
				command: displayCommand,
				name,
				readOnly: false,
				unescaped: command.unescaped,
			});
			let commandFinished = false;
			let committed = false;

			try {
				const result = await services.transport.download(createTransportCommand(command), temporaryPath, {
					signal: ctx.signal,
					timeoutMs: ctx.mode.timeoutMs,
					onLine: (stream, line) => {
						if (stream === 'stderr') {
							started.output('stderr', services.masker.mask(line), false);
						}
					},
				});
				const exitCode = ctx.signal.aborted ? null : result.exitCode;
				const stopReason = result.stopReason ?? (ctx.signal.aborted ? 'aborted' : undefined);

				started.finish(exitCode, stopReason);
				commandFinished = true;

				if (exitCode !== 0 || stopReason !== undefined) {
					throw new CommandFailedError(
						{
							command: displayCommand,
							exitCode,
							stopReason,
							stdout: '',
							stderr: services.masker.mask(result.stderr),
							host: services.events.location.hostName,
						},
						stopReason === 'aborted' ? abortCause(ctx.signal) : undefined,
					);
				}

				await validate?.(temporaryPath);
				await rename(temporaryPath, localPath);
				committed = true;

				return { ...createStepResult('changed'), bytes: result.bytes, sha256: result.sha256 };
			} catch (error) {
				if (!commandFinished) {
					const aborted = ctx.signal.aborted;

					started.output('stderr', services.masker.mask(errorMessage(error)), false);
					started.finish(aborted ? null : 1, aborted ? 'aborted' : undefined);
				}

				throw error;
			} finally {
				if (!committed) {
					await unlink(temporaryPath).catch(() => undefined);
				}
			}
		},
	});
});
