import { setTimeout as sleep } from 'node:timers/promises';

import { procBootId, rebootMark, rebootMarked, systemctlFailed, systemctlSystemRunning, systemdRunReboot } from 'taskop-shell';
import type { TaskopText } from 'taskop-shell/errors';

import { assertContextActive, assertHostContext } from '../../context/index.ts';
import { createStepResult, executeShell, IgnoredFailure, runStep } from '../../execution/index.ts';
import { CoreError, parseDuration } from '../../shared/index.ts';

import type { ChangeContext, HostServices } from '../../context/index.ts';
import type { CommandTag, ExecResult, StepResult } from '../../execution/index.ts';
import type { Transport } from '../../services/index.ts';
import type { CoreText, Duration } from '../../shared/index.ts';
import { ask } from '../ask/index.ts';
import { definePrimitive } from '../define-primitive.ts';
import { ensure } from '../ensure/index.ts';
import { invoke } from '../invoke/index.ts';
import { log } from '../log/index.ts';
import { remote } from '../remote/index.ts';

import { RebootBootError, RebootTimeoutError } from './reboot-errors.ts';
import { rebootStatus } from './reboot-status.ts';
import { RebootReasonsPath } from './reboot.constants.ts';
import type { RebootApi, RebootOptions } from './reboot.types.ts';

const Quietly = { quiet: true };

type ResolvedRebootOptions = Required<RebootOptions>;

const Defaults: ResolvedRebootOptions = { timeout: '5m', interval: '5s', bootTimeout: '2m' };

// a probe that hangs after connecting must not eat the whole wait
const ProbeTimeout = '30s';

// `require` in `--check` changes nothing on the host, so `ifRequired` of the same run learns about it from here
const CheckModeReasonsKey = Symbol('reboot-reasons-in-check');

const assertReason = (reason: string | undefined): void => {
	if (reason !== undefined && /[\n\r]/.test(reason)) {
		throw new CoreError('core.reboot.multiline-reason', { reason });
	}
};

const unique = <Value>(values: readonly Value[]): Value[] => [...new Set(values)];

// Without the shared connection: its master died with the host, and a command through it would hang until
// `ServerAliveCountMax` gives up.
const probeBootId = async (ctx: ChangeContext, services: HostServices): Promise<ExecResult> => {
	const transport: Transport = {
		...services.transport,
		exec: async (command, options) => services.transport.exec(command, { ...options, multiplex: false }),
	};
	const options = { readOnly: true, nothrow: true, quiet: true, timeout: ProbeTimeout, name: procBootId.name };
	const probe: CommandTag = async (strings, ...values) => executeShell({ ctx, services, transport, options }, strings, values);

	return probe`${procBootId.build()}`;
};

// The same boot id — the host hasn't gone down yet; no answer — it is still booting.
const waitForNewBoot = async (
	ctx: ChangeContext,
	services: HostServices,
	previousBootId: string,
	{ timeout, interval }: ResolvedRebootOptions,
): Promise<void> => {
	const intervalMs = parseDuration(interval);
	const attempts = Math.max(1, Math.ceil(parseDuration(timeout) / Math.max(intervalMs, 1)));

	const attempt = async (number: number): Promise<void> => {
		await sleep(intervalMs, undefined, { signal: ctx.signal });

		const result = await probeBootId(ctx, services);
		const bootId = result.exitCode === 0 ? result.stdout.trim() : '';

		if (bootId !== '' && bootId !== previousBootId) {
			return;
		}

		if (number >= attempts) {
			throw new RebootTimeoutError(ctx.host.name, timeout);
		}

		await attempt(number + 1);
	};

	await attempt(1);
};

// `degraded` (a unit failed) is reported, not fatal: the host is up and the task may still have work to do.
// `remote`, not `invoke`: a timeout of `--wait` is an answer here («did not boot»), not a failure of the command.
const waitForSystem = async (ctx: ChangeContext, bootTimeout: Duration): Promise<void> => {
	const options = { readOnly: true, nothrow: true, quiet: true, timeout: bootTimeout, name: systemctlSystemRunning.name };
	const result = await remote(ctx, options)`${systemctlSystemRunning.build()}`;
	const state = result.exitCode === null ? 'unknown' : systemctlSystemRunning.parse({ ...result, exitCode: result.exitCode });

	if (state === 'running') {
		return;
	}

	if (state === 'degraded') {
		const units = await invoke(ctx, systemctlFailed, undefined, Quietly);

		log(ctx).warn({ code: 'core.log.failed-units', params: { units } } satisfies CoreText);

		return;
	}

	if (result.stopReason === 'timeout') {
		throw new RebootBootError('core.reboot.boot-timeout', { hostName: ctx.host.name, timeout: String(bootTimeout) });
	}

	throw new RebootBootError('core.reboot.boot-state', { hostName: ctx.host.name, state: result.stdout.trim() });
};

const confirmReboot = async (ctx: ChangeContext, reasons: readonly TaskopText[]): Promise<boolean> => {
	const message: CoreText = { code: 'core.ask.reboot', params: { hostName: ctx.host.name, reasons } };
	const confirmed = await ask(ctx).confirm({ message });

	if (!confirmed) {
		log(ctx).warn({ code: 'core.log.reboot-declined', params: {} } satisfies CoreText);
	}

	return confirmed;
};

// The boot id before the reboot tells the new boot from a host that hasn't gone down yet.
const rebootAndWait = async (
	ctx: ChangeContext,
	services: HostServices,
	reasons: readonly TaskopText[],
	options: ResolvedRebootOptions,
): Promise<void> => {
	const bootId = await invoke(ctx, procBootId, undefined, Quietly);

	services.events.emit({ type: 'host.rebooting', reasons });

	const startedAt = services.clock.monotonic();

	await invoke(ctx, systemdRunReboot);
	// Only this host's master: hosts behind it as a jump host keep theirs, the primitive can't reach their transports.
	await services.transport.disconnect();
	await waitForNewBoot(ctx, services, bootId, options);
	services.events.emit({ type: 'host.rebooted', downtimeMs: services.clock.monotonic() - startedAt });
	await waitForSystem(ctx, options.bootTimeout);
};

const performReboot = async (
	ctx: ChangeContext,
	services: HostServices,
	reasons: readonly TaskopText[],
	options: ResolvedRebootOptions,
): Promise<StepResult> => {
	if (ctx.mode.check) {
		return createStepResult('would-change');
	}

	if (!await confirmReboot(ctx, reasons)) {
		return createStepResult('skipped');
	}

	await rebootAndWait(ctx, services, reasons, options);

	return createStepResult('changed');
};

// `require` in `--check` remembers its reason for `ifRequired` of the same run
const rememberCheckModeReason = (services: HostServices, reason: string | undefined): void => {
	const pending = services.hostMemo.get<readonly string[]>(CheckModeReasonsKey) ?? [];
	const reasons = reason === undefined ? pending : [...pending, reason];

	services.hostMemo.set(CheckModeReasonsKey, unique(reasons));
};

// A primitive, not an operation: it needs the transport to drop the dead connection.
export const reboot = definePrimitive((ctx: ChangeContext, services: HostServices): RebootApi => {
	assertHostContext(ctx, 'reboot');

	const resolve = (options: RebootOptions = {}): ResolvedRebootOptions => ({ ...Defaults, ...options });

	return {
		require: async (reason): Promise<StepResult> => {
			assertContextActive(ctx);
			assertReason(reason);

			const result = await ensure(ctx, {
				name: reason === undefined ? 'reboot required' : `reboot required: ${reason}`,
				check: async () => invoke(ctx, rebootMarked, { reasonsPath: RebootReasonsPath, reason }, Quietly),
				apply: async () => {
					await invoke(ctx, rebootMark, { reasonsPath: RebootReasonsPath, reason });
				},
			});

			if (result.status === 'would-change') {
				rememberCheckModeReason(services, reason);
			}

			return result;
		},
		ifRequired: async (options): Promise<StepResult> => {
			assertContextActive(ctx);

			return runStep(services, {
				name: 'reboot if required',
				ignored: () => IgnoredFailure,
				run: async () => {
					const status = await rebootStatus(ctx);
					const pending = services.hostMemo.get<readonly string[]>(CheckModeReasonsKey);

					if (!status.required && pending === undefined) {
						return createStepResult('ok');
					}

					return performReboot(ctx, services, unique([...status.reasons, ...(pending ?? [])]), resolve(options));
				},
			});
		},
		now: async (options): Promise<StepResult> => {
			assertContextActive(ctx);

			return runStep(services, {
				name: 'reboot',
				ignored: () => IgnoredFailure,
				run: async () => {
					const { reasons } = await rebootStatus(ctx);

					return performReboot(ctx, services, reasons, resolve(options));
				},
			});
		},
	};
});
