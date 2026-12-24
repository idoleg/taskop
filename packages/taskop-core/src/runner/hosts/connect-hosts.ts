import { rawShell } from 'taskop-shell';
import { TaskopError } from 'taskop-shell/errors';

import { isLocalHost } from '../../config/index.ts';
import {
	bindContext,
	createHostResources,
	createHostVarsContext,
	createRunServices,
	expireContext,
} from '../../context/index.ts';
import {
	assertSshEndpoint,
	createHostTransport,
	createRemoteCommand,
	isSameConnection,
} from '../../services/index.ts';
import { mapSequential, parseDuration, serializeError } from '../../shared/index.ts';

import type { Host, HostConnection } from '../../config/index.ts';
import type { ContextConnection, HostResources, RunContext, RunData, RunResources, VarsRecord } from '../../context/index.ts';
import type { CommandResult, SshConnection } from '../../services/index.ts';
import type { CoreThrownErrorDetails } from '../../shared/index.ts';
import type { ConnectedHost, RunSession } from '../session/index.ts';
import { resolveDeclaredVars, resolveValue, resolveVars } from '../vars/index.ts';

// The connection of the run: `--bootstrap` puts `bootstrapConnection` over the regular one; a jump host always uses its regular one.
export const selectConnection = (host: Host, bootstrap: boolean): HostConnection =>
	bootstrap ? { ...host.connection, ...host.bootstrapConnection } : host.connection;

// Values are resolved lazily, only for hosts of the plan. `local` has nothing to resolve: its transport is local processes.
export const resolveConnection = async (host: Host, ctx: RunContext, bootstrap: boolean): Promise<SshConnection> => {
	if (isLocalHost(host)) {
		return { name: host.name, host: 'localhost' };
	}

	const connection = selectConnection(host, bootstrap);
	const [address, port, user, jumpHost] = await Promise.all([
		resolveValue(connection.host, ctx),
		connection.port === undefined ? undefined : resolveValue(connection.port, ctx),
		connection.user === undefined ? undefined : resolveValue(connection.user, ctx),
		connection.jumpHost === undefined ? undefined : resolveConnection(connection.jumpHost, ctx, false),
	]);

	assertSshEndpoint({ host: address, user });

	const connectTimeoutMs = connection.connectTimeout === undefined ? undefined : parseDuration(connection.connectTimeout);

	return {
		name: host.name,
		host: address,
		port,
		user,
		jumpHost,
		connectTimeoutMs,
		become: connection.become,
	};
};

// The port ssh uses when the config sets none.
const DefaultSshPort = 22;

export const toContextConnection = ({ host, port, user, become }: SshConnection): ContextConnection => ({
	host,
	port: port ?? DefaultSshPort,
	user,
	become: become ?? false,
});

// ssh itself fails with 255, so another code with `become` comes from `sudo -n`: it wants a password
const SshFailureExitCode = 255;

const describeConnectFailure = (hostName: string, result: CommandResult, become: boolean): ConnectionFailure => ({
	hostName,
	stderr: result.stderr.trim(),
	stopReason: result.stopReason,
	exitCode: result.exitCode,
	sudoPassword: become && result.exitCode !== null && result.exitCode !== SshFailureExitCode,
});

// Only for hosts of the plan, before connecting, after `connection`: a var may read the regular connection.
export const resolveHostVars = async (
	{ run, runData, vars }: { readonly run: RunResources; readonly runData: RunData; readonly vars: VarsRecord },
	host: Host,
	connection: ContextConnection,
): Promise<VarsRecord> => {
	const ctx = bindContext(createHostVarsContext(runData, vars, { name: host.name, connection }), createRunServices(run));

	try {
		return await resolveVars(host.vars, ctx);
	} finally {
		expireContext(ctx);
	}
};

type ConnectionFailure = CoreThrownErrorDetails['core.connection.failed'];

class ConnectionError extends TaskopError<'core.connection.failed', ConnectionFailure> {
	public constructor(failure: ConnectionFailure) {
		super('core.connection.failed', failure);
	}
}

interface ResolvedConnections {
	// what the run connects with
	readonly connection: SshConnection;
	// with `--bootstrap`: the regular connection, which tasks see
	readonly regularConnection: SshConnection | undefined;
}

const resolveHostConnections = async ({ runContext, mode }: RunSession, host: Host): Promise<ResolvedConnections> => {
	const [connection, regularConnection] = await Promise.all([
		resolveConnection(host, runContext, mode.bootstrap),
		// tasks see the regular one even with `--bootstrap`: they set the host up for it
		mode.bootstrap && !isLocalHost(host) ? resolveConnection(host, runContext, false) : undefined,
	]);

	return { connection, regularConnection };
};

// A trivial command opens the ControlMaster connection, so the first task doesn't pay for it and a broken host fails early.
const openHostTransport = async (
	session: RunSession,
	host: Host,
	{ connection, regularConnection }: ResolvedConnections,
	startedAt: number,
): Promise<HostResources> => {
	const { bus, clock, mode, signal } = session;

	bus.emit({
		type: 'host.connecting',
		hostName: host.name,
		connection: {
			host: connection.host,
			port: connection.port,
			user: connection.user,
			jumpHostName: selectConnection(host, mode.bootstrap).jumpHost?.name,
		},
	});

	const { transport, connections, current } = createHostTransport({
		connection,
		regular: regularConnection,
		createTransport: (target) => session.createTransport(target, host),
		onFallback: (from, to) => bus.emit({ type: 'host.reconnected', hostName: host.name, from, to, reason: 'fallback' }),
	});

	session.transports.push(transport);

	// asked before the first command, which would open the connection itself
	const kept = await transport.keptConnections();
	const result = await transport.exec(createRemoteCommand(rawShell`true`), { signal });

	if (result.exitCode !== 0) {
		throw new ConnectionError(describeConnectFailure(host.name, result, current().become ?? false));
	}

	const jumpHosts = kept.jumpHosts.map(({ name, kept: keptConnection }) => ({ name, keptConnection }));

	bus.emit({
		type: 'host.connected',
		hostName: host.name,
		durationMs: clock.monotonic() - startedAt,
		keptConnection: kept.host,
		// events carry only the fields that are set
		...(jumpHosts.length === 0 ? {} : { jumpHosts }),
	});

	return createHostResources(transport, connections);
};

const connectHost = async (session: RunSession, host: Host): Promise<ConnectedHost | undefined> => {
	const { bus, clock, runContext } = session;
	const startedAt = clock.monotonic();

	try {
		const connections = await resolveHostConnections(session, host);
		const { connection, regularConnection } = connections;
		const vars = await resolveHostVars(
			{ run: session.run, runData: session.runData, vars: runContext.vars },
			host,
			toContextConnection(regularConnection ?? connection),
		);
		// a value of a function that doesn't fit a schema fails the host before ssh, like a failed `connection`
		const declared = resolveDeclaredVars(session, host, vars);
		const resources = await openHostTransport(session, host, connections, startedAt);
		const bootstrapped = regularConnection !== undefined && !isSameConnection(connection, regularConnection);

		return {
			host,
			connection: toContextConnection(regularConnection ?? connection),
			bootstrapConnection: bootstrapped ? toContextConnection(connection) : undefined,
			vars,
			declared,
			resources,
		};
	} catch (error) {
		bus.emit({ type: 'host.failed', hostName: host.name, error: serializeError(error), durationMs: clock.monotonic() - startedAt });

		return undefined;
	}
};

// One host after another, in the order of the plan; a failed host doesn't stop the others.
export const connectHosts = async (session: RunSession): Promise<Map<string, ConnectedHost>> => {
	const hosts = session.plan.hosts.flatMap((planned) => session.config.hosts.filter((host) => host.name === planned.name));
	const connected = await mapSequential(hosts, async (host) => {
		if (session.signal.aborted || session.isStopped()) {
			return undefined;
		}

		const result = await connectHost(session, host);

		if (!result && session.mode.failFast) {
			session.stop();
		}

		return result;
	});

	return new Map(
		connected
			.filter((result) => result !== undefined)
			.map((result) => [result.host.name, result]),
	);
};
