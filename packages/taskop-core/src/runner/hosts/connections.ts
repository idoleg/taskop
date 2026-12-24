import { resolveHostFilter } from '../../plan/index.ts';
import { closeControlSockets, listControlSockets, resolveControlDirectory } from '../../services/index.ts';
import { parseDuration } from '../../shared/index.ts';

import type { ValidatedConfig } from '../../config/index.ts';
import type { ProcessRunner } from '../../services/index.ts';
import type { CoreIssue, Duration } from '../../shared/index.ts';

// The directory of the control sockets of a config: the same for a run, `taskop list` and `taskop disconnect`.
// Sockets are named `<host>-%C`, so the longest host name counts against the length limit.
export const resolveConfigControlDirectory = (config: ValidatedConfig, preferredDirectory: string): string =>
	resolveControlDirectory(preferredDirectory, Math.max(0, ...config.hosts.map((host) => Buffer.byteLength(host.name) + 1)));

// ssh takes whole seconds; at least one: `ControlPersist=0` would keep a master forever
export const toControlPersist = (duration: Duration): string => `${Math.max(1, Math.ceil(parseDuration(duration) / 1000))}s`;

export interface ConnectionsOptions {
	// `.taskop/cm` next to taskop.config.ts; a shorter fallback when sockets there would be too long
	readonly controlDirectory: string;
	// tests pass a fake `ssh -O`
	readonly runProcess?: ProcessRunner;
}

// Hosts with a shared connection still open after a run (`defaults.keepConnections`), in the order of the config.
// A jump host counts too: its master was opened for the host behind it.
export const listOpenConnections = async (config: ValidatedConfig, options: ConnectionsOptions): Promise<string[]> => {
	const sockets = await listControlSockets(resolveConfigControlDirectory(config, options.controlDirectory), options.runProcess);
	const open = new Set(sockets.map((socket) => socket.hostName));

	return config.hosts.map((host) => host.name).filter((name) => open.has(name));
};

export interface CloseConnectionsResult {
	readonly closed: readonly string[];
	// unknown names of `--hosts`
	readonly errors: readonly CoreIssue[];
}

// `hosts` — names of hosts and groups as in `--hosts`; absent — every host.
export const closeConnections = async (
	config: ValidatedConfig,
	hosts: readonly string[] | undefined,
	options: ConnectionsOptions,
): Promise<CloseConnectionsResult> => {
	const filter = resolveHostFilter(config, hosts);

	if (filter.errors.length > 0) {
		return { closed: [], errors: filter.errors };
	}

	const directory = resolveConfigControlDirectory(config, options.controlDirectory);
	const hostNames = filter.hostNames === undefined ? undefined : [...filter.hostNames];
	const sockets = await closeControlSockets(directory, hostNames, options.runProcess);
	const closed = new Set(sockets.map((socket) => socket.hostName));

	return { closed: config.hosts.map((host) => host.name).filter((name) => closed.has(name)), errors: [] };
};
