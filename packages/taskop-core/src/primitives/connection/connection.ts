import { setTimeout as sleep } from 'node:timers/promises';

import { assertContextActive, assertHostContext } from '../../context/index.ts';
import { createStepResult, executeShell, IgnoredFailure, runStep } from '../../execution/index.ts';
import { formatEndpoint } from '../../services/index.ts';
import { parseDuration } from '../../shared/index.ts';

import type { ChangeContext, HostServices } from '../../context/index.ts';
import type { CommandTag, ExecResult, StepResult } from '../../execution/index.ts';
import type { ConnectionKind, PendingReconnect, Transport } from '../../services/index.ts';
import { definePrimitive } from '../define-primitive.ts';

import { RegularConnectionError } from './connection-errors.ts';
import type { ConnectionApi, UseRegularOptions } from './connection.types.ts';

const Defaults: Required<UseRegularOptions> = { timeout: '30s', interval: '2s' };

// a probe that hangs after connecting must not eat the whole wait
const ProbeTimeout = '15s';

const AuthRejectedPattern = /Permission denied \(/;
const HostKeyChangedPattern = /REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed/;

interface RegularEndpoint {
	readonly hostName: string;
	readonly endpoint: string;
}

// What ssh says about a changed host key: the name in known_hosts (`[203.0.113.10]:2222`), the new fingerprint
// and the line of the old key.
const changedHostKeyError = ({ hostName, endpoint }: RegularEndpoint, stderr: string): RegularConnectionError => {
	const knownHostsName = /Host key for (\S+) has changed/.exec(stderr)?.[1];
	const fingerprint = /key sent by the remote host is\s+(\S+?)\.?\s*$/m.exec(stderr)?.[1];
	const offending = /Offending \S+ key in (\S+)/.exec(stderr)?.[1];

	return new RegularConnectionError('core.connection.regular-host-key', { hostName, endpoint, knownHostsName, fingerprint, offending });
};

// A refusal that the next try won't change; `undefined` — worth retrying, sshd may be restarting.
const finalRejection = (endpoint: RegularEndpoint, stderr: string): RegularConnectionError | undefined => {
	// every try would be a failed login for fail2ban
	if (AuthRejectedPattern.test(stderr)) {
		return new RegularConnectionError('core.connection.regular-rejected', { ...endpoint, stderr: stderr.trim() });
	}

	return HostKeyChangedPattern.test(stderr) ? changedHostKeyError(endpoint, stderr) : undefined;
};

// Without the shared connection: a master of the regular connection would outlive a failed check, and the probe
// must open a new connection the way the next command after the switch will.
const probeRegular = async (ctx: ChangeContext, services: HostServices, pending: PendingReconnect): Promise<ExecResult> => {
	const transport: Transport = {
		...pending.transport,
		exec: async (command, options) => pending.transport.exec(command, { ...options, multiplex: false }),
	};
	const options = { readOnly: true, nothrow: true, quiet: true, timeout: ProbeTimeout };
	const probe: CommandTag = async (strings, ...values) => executeShell({ ctx, services, transport, options }, strings, values);

	return probe`true`;
};

const waitForRegular = async (
	ctx: ChangeContext,
	services: HostServices,
	pending: PendingReconnect,
	{ timeout, interval }: Required<UseRegularOptions>,
): Promise<void> => {
	const intervalMs = parseDuration(interval);
	const attempts = Math.max(1, Math.ceil(parseDuration(timeout) / Math.max(intervalMs, 1)));

	const attempt = async (number: number): Promise<void> => {
		const result = await probeRegular(ctx, services, pending);

		if (result.exitCode === 0) {
			return;
		}

		const endpoint = { hostName: ctx.host.name, endpoint: formatEndpoint(pending.to) };
		const rejection = finalRejection(endpoint, result.stderr);

		if (rejection !== undefined) {
			throw rejection;
		}

		if (number >= attempts) {
			throw new RegularConnectionError('core.connection.regular-timeout', {
				...endpoint,
				timeout: String(timeout),
				stderr: result.stderr.trim(),
				stopReason: result.stopReason,
				exitCode: result.exitCode,
			});
		}

		await sleep(intervalMs, undefined, { signal: ctx.signal });
		await attempt(number + 1);
	};

	await attempt(1);
};

// A primitive, not an operation: it moves the transport of the host to another connection.
export const connection = definePrimitive((ctx: ChangeContext, services: HostServices): ConnectionApi => {
	assertHostContext(ctx, 'connection');

	return {
		current: (): ConnectionKind => {
			assertContextActive(ctx);

			return services.connections.current();
		},
		useRegular: async (options): Promise<StepResult> => {
			assertContextActive(ctx);

			return runStep(services, {
				name: 'use regular connection',
				ignored: () => IgnoredFailure,
				run: async () => {
					const pending = services.connections.pending();

					if (pending === undefined) {
						return createStepResult('ok');
					}

					if (ctx.mode.check) {
						return createStepResult('would-change');
					}

					await waitForRegular(ctx, services, pending, { ...Defaults, ...options });
					await pending.switch();
					services.events.emit({ type: 'host.reconnected', from: pending.from, to: pending.to, reason: 'useRegular' });

					return createStepResult('changed');
				},
			});
		},
	};
});
