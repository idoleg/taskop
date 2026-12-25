import os from 'node:os';
import path from 'node:path';

import { quoteRsyncArgument, quoteShellArgument } from 'taskop-shell';

import { CoreError } from '../../../shared/index.ts';

import type { RsyncTarget } from '../transfer/index.ts';

export interface SshConnection {
	// the host of the config: names its control socket, so `taskop list` and `taskop disconnect` find it
	readonly name?: string;
	readonly host: string;
	readonly port?: number;
	readonly user?: string;
	readonly jumpHost?: SshConnection;
	// `DefaultConnectTimeoutMs` when not set; `0` — no limit of its own
	readonly connectTimeoutMs?: number;
	// commands and rsync run through `sudo -n`; a jump host only forwards, so its own value is not used
	readonly become?: boolean;
}

// Where the shared connections live and how long a master outlives its last command.
export interface SshControl {
	readonly directory: string;
	// `ControlPersist` in the time format of ssh: '60s' within a run, longer with `keepConnections`
	readonly persist: string;
}

export interface SshCommandOptions {
	// `false` — without the ControlMaster: a connection of its own that doesn't touch the shared one
	readonly multiplex?: boolean;
}

// Without it ssh waits for an unreachable host as long as TCP does (a minute or more), while hosts connect one by one.
export const DefaultConnectTimeoutMs = 10_000;

// Within a run: long enough to bridge two commands, short enough to go away by itself after a crash.
export const RunControlPersist = '60s';

// Commands that go through one master at once. sshd refuses a channel over `MaxSessions` (10 by default) per
// connection; the rest of it stays for the jump hosts forwarded through it and for other runs sharing the master
// with `keepConnections`.
export const MaxParallelChannels = 4;

const connectTimeoutOptions = ({ connectTimeoutMs = DefaultConnectTimeoutMs }: SshConnection): string[] => (
	connectTimeoutMs === 0 ? [] : ['-o', `ConnectTimeout=${Math.ceil(connectTimeoutMs / 1000)}`]
);

// sun_path is 104 bytes on macOS (108 on Linux); the smaller limit is used everywhere.
export const MaxSocketPathLength = 104;

// `%C` expands to a 40-character hash; ssh first creates the socket with a 17-character random suffix.
const ExpandedSocketNameLength = 40 + 17;

export const formatDestination = (connection: SshConnection): string => (
	connection.user ? `${connection.user}@${connection.host}` : connection.host
);

// `<host>-%C`: the hash alone says nothing about whose socket it is
export const controlPathOf = (connection: SshConnection, directory: string): string => (
	path.join(directory, `${connection.name === undefined ? '' : `${connection.name}-`}%C`)
);

// `prefixLength` — the longest `<host>-` that goes before `%C`
export const fitsSocketPath = (directory: string, prefixLength = 0): boolean => (
	Buffer.byteLength(directory) + 1 + prefixLength + ExpandedSocketNameLength < MaxSocketPathLength
);

// The temporary directory of macOS is too long for a socket, so `/tmp` is the last resort.
export const resolveControlDirectory = (preferredDirectory: string, prefixLength = 0): string => {
	const userId = os.userInfo().uid;
	const candidates = [
		preferredDirectory,
		path.join(os.tmpdir(), `taskop-cm-${userId}`),
		`/tmp/taskop-cm-${userId}`,
	];
	const directory = candidates.find((candidate) => fitsSocketPath(candidate, prefixLength));

	if (!directory) {
		throw new CoreError('core.ssh.no-socket-directory', { maxLength: MaxSocketPathLength, candidates });
	}

	return directory;
};

// Jump hosts first, the outermost one first.
export const collectJumpHosts = (connection: SshConnection): SshConnection[] => (
	connection.jumpHost ? [...collectJumpHosts(connection.jumpHost), connection.jumpHost] : []
);

// ssh expands `%` tokens in ProxyCommand, so literal `%` (like `%C` of the jump's ControlPath) are doubled.
const escapeProxyTokens = (text: string): string => text.replaceAll('%', '%%');

// ProxyCommand instead of `-J`: options from the command line don't apply to `-J` hosts, while this way
// the jump connection gets BatchMode, host key checking and the same ControlMaster.
const buildProxyCommand = (jumpHost: SshConnection, control: SshControl): string => {
	const options = ['ssh', ...buildSshOptions(jumpHost, control)].map(quoteShellArgument).join(' ');
	const destination = quoteShellArgument(formatDestination(jumpHost));

	return `${escapeProxyTokens(options)} -W %h:%p ${escapeProxyTokens(destination)}`;
};

const controlOptions = (connection: SshConnection, control: SshControl, multiplex: boolean): string[] => (
	multiplex
		? [
			'-o', 'ControlMaster=auto',
			'-o', `ControlPath=${controlPathOf(connection, control.directory)}`,
			'-o', `ControlPersist=${control.persist}`,
		]
		: ['-o', 'ControlMaster=no', '-o', 'ControlPath=none']
);

// A jump host keeps its shared connection even when the target doesn't use one.
export const buildSshOptions = (connection: SshConnection, control: SshControl, { multiplex = true }: SshCommandOptions = {}): string[] => [
	...controlOptions(connection, control, multiplex),
	'-o', 'BatchMode=yes',
	'-o', 'StrictHostKeyChecking=accept-new',
	'-o', 'ServerAliveInterval=15',
	'-o', 'ServerAliveCountMax=3',
	...connectTimeoutOptions(connection),
	...(connection.port !== undefined && connection.port !== 0 ? ['-p', String(connection.port)] : []),
	...(connection.jumpHost ? ['-o', `ProxyCommand=${buildProxyCommand(connection.jumpHost, control)}`] : []),
];

export const buildSshExecArguments = (
	connection: SshConnection,
	control: SshControl,
	remoteCommand: string,
	options: SshCommandOptions = {},
): string[] => [
	...buildSshOptions(connection, control, options),
	formatDestination(connection),
	'--',
	remoteCommand,
];

// `check` — is the master of the host running, `exit` — close it; both only talk to the local socket
export const buildSshControlArguments = (connection: SshConnection, directory: string, command: 'check' | 'exit'): string[] => [
	'-O', command,
	'-o', `ControlPath=${controlPathOf(connection, directory)}`,
	...(connection.port !== undefined && connection.port !== 0 ? ['-p', String(connection.port)] : []),
	formatDestination(connection),
];

// A path no shell reads differently: openrsync and rsync before 3.2.4 pass the remote path to the shell of the host
// as it is, newer rsync quote it themselves, so quoting it here would break those. No `~`: only old ones expand it.
const RsyncRemotePathPattern = /^[A-Za-z0-9_/.,:=@%+-]+$/;

/** Throws for a remote path the shell of the host would read as code or split: `rsync` can't pass it safely. */
export const assertRsyncRemotePath = (remoteDirectory: string): void => {
	if (!RsyncRemotePathPattern.test(remoteDirectory) || remoteDirectory.startsWith('-')) {
		throw new CoreError('core.rsync.unsafe-path', { path: remoteDirectory });
	}
};

export const buildSshRsyncTarget = (connection: SshConnection, control: SshControl, remoteDirectory: string): RsyncTarget => {
	assertRsyncRemotePath(remoteDirectory);

	return {
		destination: `${formatDestination(connection)}:${remoteDirectory}`,
		remoteShell: ['ssh', ...buildSshOptions(connection, control)].map(quoteRsyncArgument).join(' '),
		rsyncPath: connection.become ? 'sudo -n rsync' : undefined,
	};
};

// ssh reads a destination word that starts with `-` as its own option: `-oProxyCommand=…` would run a command here
const UnsafeEndpointPattern = /^-|[\s\p{Cc}]/u;

/** Throws for a host or user ssh would not read as one plain word of the destination. */
export const assertSshEndpoint = ({ host, user }: Pick<SshConnection, 'host' | 'user'>): void => {
	const isUnsafe = (value: string | undefined): boolean => value !== undefined && (value === '' || UnsafeEndpointPattern.test(value));

	if (isUnsafe(host) || isUnsafe(user)) {
		const unsafeHost = isUnsafe(host) ? host : undefined;
		const unsafeUser = isUnsafe(user) ? user : undefined;

		throw new CoreError('core.ssh.unsafe-endpoint', { host: unsafeHost, user: unsafeUser });
	}
};
