import { rawShell } from 'taskop-shell';

import type { ConnectionEndpoint } from '../events/index.ts';

import { createRemoteCommand } from './remote-command.ts';
import type { SshConnection } from './ssh/index.ts';
import type { CommandResult, Transport } from './transport.types.ts';

// A switch of a `--bootstrap` run that hasn't happened yet.
export interface PendingReconnect {
	readonly from: ConnectionEndpoint;
	readonly to: ConnectionEndpoint;
	// the transport of the regular connection: to probe it before switching
	readonly transport: Transport;
	// closes the shared connection of the current transport; commands go over the regular one from now on
	readonly switch: () => Promise<void>;
}

export type ConnectionKind = 'bootstrap' | 'regular';

export interface HostConnections {
	// where the commands go now
	readonly current: () => ConnectionKind;
	// `undefined` — there is nothing to switch to: the commands already go over the regular connection,
	// or the bootstrap one differs only in `become`
	readonly pending: () => PendingReconnect | undefined;
}

export const SingleConnection: HostConnections = { current: () => 'regular', pending: () => undefined };

export interface HostTransportOptions {
	readonly connection: SshConnection;
	// the regular connection of a `--bootstrap` run; `connection` is then the bootstrap one
	readonly regular?: SshConnection;
	readonly createTransport: (connection: SshConnection) => Transport;
	// a new connection over `connection` was not established, and the regular one answered
	readonly onFallback?: (from: ConnectionEndpoint, to: ConnectionEndpoint) => void;
}

export interface HostTransport {
	// delegates to the transport of the current connection; `close` closes every transport it created
	readonly transport: Transport;
	readonly connections: HostConnections;
	readonly current: () => SshConnection;
}

// ssh fails with 255 itself. Only messages of a connection that was never established: a command cut in the middle
// may have run, and it must not run again over the other connection.
const NotEstablishedPattern = new RegExp([
	String.raw`ssh: connect to host \S+ port \d+:`,
	String.raw`ssh: Could not resolve hostname`,
	String.raw`kex_exchange_identification:`,
	String.raw`Connection (closed|reset) by \S+ port \d+`,
	String.raw`Connection timed out during banner exchange`,
	String.raw`Permission denied \(`,
].join('|'));

const SshFailureExitCode = 255;

export const isNotEstablished = (result: CommandResult): boolean => (
	result.exitCode === SshFailureExitCode && NotEstablishedPattern.test(result.stderr)
);

export const toEndpoint = ({ host, port, user }: SshConnection): ConnectionEndpoint => ({
	host,
	...(port === undefined ? {} : { port }),
	...(user === undefined ? {} : { user }),
});

const DefaultSshPort = 22;

// `become` alone is not another endpoint: there is nothing to switch to, the regular connection is the same sshd.
export const isSameEndpoint = (first: SshConnection, second: SshConnection): boolean => (
	first.host === second.host
	&& (first.port ?? DefaultSshPort) === (second.port ?? DefaultSshPort)
	&& first.user === second.user
);

// A `bootstrapConnection` that changes nothing (or a host without one) is no bootstrap connection at all.
export const isSameConnection = (first: SshConnection, second: SshConnection): boolean => (
	isSameEndpoint(first, second) && (first.become ?? false) === (second.become ?? false)
);

// The transport of a host in a run. With `--bootstrap` it knows both connections and moves to the regular one,
// explicitly (`connection(ctx).useRegular()`) or when the bootstrap one stops accepting new connections.
export const createHostTransport = ({ connection, regular, createTransport, onFallback }: HostTransportOptions): HostTransport => {
	const transports = new Map<SshConnection, Transport>();
	const bootstrap = regular !== undefined && !isSameConnection(connection, regular);
	let current = connection;
	let switched = !bootstrap || isSameEndpoint(connection, regular);

	const transportOf = (target: SshConnection): Transport => {
		const existing = transports.get(target);

		if (existing) {
			return existing;
		}

		const created = createTransport(target);

		transports.set(target, created);

		return created;
	};

	transportOf(connection);

	const switchTo = (target: SshConnection): void => {
		current = target;
		switched = true;
	};

	const pendingTarget = (): SshConnection | undefined => (switched ? undefined : regular);

	const exec: Transport['exec'] = async (command, options) => {
		const result = await transportOf(current).exec(command, options);
		const target = pendingTarget();

		if (target === undefined || !isNotEstablished(result)) {
			return result;
		}

		const fallback = await transportOf(target).exec(command, options);

		if (isNotEstablished(fallback)) {
			return result;
		}

		const from = current;

		switchTo(target);
		onFallback?.(toEndpoint(from), toEndpoint(target));

		return fallback;
	};

	// download and rsync report a failed connection their own way: a trivial command picks the connection first
	const ensureConnection = async (signal: AbortSignal | undefined): Promise<void> => {
		if (pendingTarget() !== undefined) {
			await exec(createRemoteCommand(rawShell`true`), { signal });
		}
	};

	const transport: Transport = {
		exec,
		download: async (command, localPath, options) => {
			await ensureConnection(options?.signal);

			return transportOf(current).download(command, localPath, options);
		},
		sync: async (localDirectory, remoteDirectory, options) => {
			await ensureConnection(options?.signal);

			return transportOf(current).sync(localDirectory, remoteDirectory, options);
		},
		keptConnections: async () => transportOf(current).keptConnections(),
		disconnect: async () => transportOf(current).disconnect(),
		close: async () => {
			await Promise.all([...transports.values()].map(async (created) => created.close()));
		},
	};

	const pendingReconnect = (): PendingReconnect | undefined => {
		const target = pendingTarget();

		if (target === undefined) {
			return undefined;
		}

		return {
			from: toEndpoint(current),
			to: toEndpoint(target),
			transport: transportOf(target),
			switch: async (): Promise<void> => {
				await transportOf(current).disconnect();
				switchTo(target);
			},
		};
	};

	return {
		transport,
		current: () => current,
		connections: {
			current: () => (bootstrap && current !== regular ? 'bootstrap' : 'regular'),
			pending: pendingReconnect,
		},
	};
};
