import { needrestartKernel, outputLines, readFile, rebootRequiredFile } from 'taskop-shell';
import type { TaskopText } from 'taskop-shell/errors';

import { assertHostContext } from '../../context/index.ts';

import type { HostContext } from '../../context/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';
import { invoke } from '../invoke/index.ts';

import { KernelReason, RebootReasonsPath } from './reboot.constants.ts';
import type { RebootStatus } from './reboot.types.ts';

const Quietly = { quiet: true };

/**
 * Whether the host needs a reboot and why: the mark of Debian with its packages, the reasons of `reboot(ctx).require`
 * and a newer kernel than the running one (needrestart, when it is there). Read-only: works in preflight and `--check`.
 */
export const rebootStatus = definePrimitiveFunction(async (ctx: HostContext): Promise<RebootStatus> => {
	assertHostContext(ctx, 'rebootStatus');

	const [mark, ownReasons, kernel] = await Promise.all([
		invoke(ctx, rebootRequiredFile, undefined, Quietly),
		invoke(ctx, readFile, RebootReasonsPath, Quietly),
		invoke(ctx, needrestartKernel, undefined, Quietly),
	]);
	const newerKernel = kernel?.status === 'abi-upgrade' || kernel?.status === 'version-upgrade';
	const ownReasonLines = ownReasons === null ? [] : outputLines(ownReasons).map((line) => line.trim());
	const reasons: TaskopText[] = [...mark.packages, ...ownReasonLines, ...(newerKernel ? [KernelReason] : [])];

	return { required: mark.required || newerKernel, reasons: [...new Set(reasons)] };
});
