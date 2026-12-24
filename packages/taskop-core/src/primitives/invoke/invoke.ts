import { missingPrograms, OutputFormatError } from 'taskop-shell';
import type { Command } from 'taskop-shell';

import { assertHostContext } from '../../context/index.ts';
import { assertNoSecretArguments, executeScript } from '../../execution/index.ts';

import type { HostContext } from '../../context/index.ts';
import type { HostServices } from '../../context/index.ts';
import type { ExecResult, StepResult } from '../../execution/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';

import { findMissing } from './find-missing.ts';
import type { ChangeInvokeOptions, Invoke, InvokeOutcome } from './invoke.types.ts';
import { MissingProgramsError } from './programs-errors.ts';

const parseOutput = <Args, Result>(
	ctx: HostContext,
	command: Command<Args, Result>,
	result: ExecResult,
	args: Args,
	local: boolean,
): Result => {
	const { stdout, stderr, exitCode } = result;

	try {
		return command.parse({ stdout, stderr, exitCode: exitCode ?? 0 }, args);
	} catch (error) {
		if (error instanceof OutputFormatError) {
			const hostName = local ? undefined : ctx.host.name;

			throw new OutputFormatError(error.code, { ...error.details, command: command.name, hostName });
		}

		throw error;
	}
};

const stepResultOf = ({ status, changed, ignored }: StepResult): StepResult => ({ status, changed, ignored });

const requirePrograms = async <Args, Result>(ctx: HostContext, services: HostServices, command: Command<Args, Result>): Promise<void> => {
	// the check is `invoke` of `missingPrograms`: it needs no programs itself, so this stops there
	if (command.programs.length === 0) {
		return;
	}

	const missing = await findMissing(services.hostMemo, command.programs, async (names) => invoke(ctx, missingPrograms, names));

	if (missing.length > 0) {
		throw new MissingProgramsError(missing, ctx.host.name, command.name);
	}
};

/**
 * Runs a `defineCommand` command the way `remote` does and gives its parsed answer.
 * Checks `programs` first; a code outside `exitCodes` is `CommandFailedError`, an unreadable output — `OutputFormatError`
 * with the command and the host. A reading command gives `Result`, a changing one `{ executed, result }`:
 * `--check` skips it, so `parse` never gets the empty output of a command that did not run.
 */
export const invoke: Invoke = definePrimitiveFunction(async <Args, Result>(
	ctx: HostContext,
	services: HostServices,
	command: Command<Args, Result>,
	args: Args,
	options: ChangeInvokeOptions = {},
): Promise<InvokeOutcome<Result> | Result> => {
	assertHostContext(ctx, 'invoke');

	const { where, quiet = command.quiet, ...commandOptions } = options;
	const local = where === 'local';

	// on this machine there is no host to remember the answer for, and a failed start says the same
	if (!local) {
		await requirePrograms(ctx, services, command);
	}

	const shell = command.build(args);

	// the text, not the arguments: `build` has already turned them into text
	assertNoSecretArguments([shell], services.masker);

	const result = await executeScript(
		{
			ctx,
			services,
			transport: local ? services.localTransport : services.transport,
			options: {
				...commandOptions,
				quiet,
				name: command.name,
				readOnly: command.readOnly,
				secretStdout: command.secretStdout,
			},
			readOnlyPhase: ctx.kind === 'preflight' ? 'preflight' : undefined,
			hostMemo: local ? undefined : services.hostMemo,
			exitCodes: command.exitCodes,
			commandName: command.name,
		},
		shell,
	);

	const step = stepResultOf(result);

	if (result.ignored || !result.executed) {
		return { ...step, executed: false };
	}

	const parsed = parseOutput(ctx, command, result, args, local);

	return command.readOnly ? parsed : { ...step, executed: true, result: parsed };
}) as Invoke;
