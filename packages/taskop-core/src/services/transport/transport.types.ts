import type { RawShell } from 'taskop-shell';

import type { CommandStopReason, CommandStream } from '../events/index.ts';

import type { RemoteCommand } from './remote-command.ts';

export interface ExecOptions {
	readonly input?: Buffer | string;
	readonly signal?: AbortSignal;
	// `0` — no timeout
	readonly timeoutMs?: number;
	// called for every complete line; an incomplete line is flushed when the process ends
	readonly onLine?: (stream: CommandStream, line: string) => void;
	// `false` — a connection of its own instead of the shared one: probing a rebooting host, whose master is dead
	readonly multiplex?: boolean;
}

// A non-zero exit code is a normal result here: whether it is an error is decided by the caller.
export interface CommandResult {
	// `null` — the process was stopped, see `stopReason`
	readonly exitCode: number | null;
	readonly stdout: string;
	readonly stderr: string;
	readonly stopReason?: CommandStopReason;
}

export interface SyncOptions {
	readonly delete?: boolean;
	readonly dryRun?: boolean;
	readonly exclude?: readonly string[];
	readonly signal?: AbortSignal;
}

export interface SyncResult {
	// `rsync --itemize-changes` lines; empty — nothing changed
	readonly changes: readonly string[];
}

export interface TransportDownloadOptions {
	readonly signal?: AbortSignal;
	// `0` — no timeout
	readonly timeoutMs?: number;
	// only stderr is forwarded: stdout is binary data
	readonly onLine?: (stream: CommandStream, line: string) => void;
}

export interface TransportDownloadResult {
	readonly bytes: number;
	readonly sha256: string;
	readonly exitCode: number | null;
	readonly stderr: string;
	readonly stopReason?: CommandStopReason;
}

// Which shared connections an earlier run kept open (`keepConnections`): of the host and of each jump host on the way.
export interface KeptConnections {
	readonly host: boolean;
	// the outermost first, as the connection goes through them
	readonly jumpHosts: readonly { readonly name: string; readonly kept: boolean }[];
}

export interface Transport {
	exec: (command: RemoteCommand, options?: ExecOptions) => Promise<CommandResult>;
	// the file is created with mode 0600: it is usually a backup of the host
	download: (command: RawShell, localPath: string, options?: TransportDownloadOptions) => Promise<TransportDownloadResult>;
	sync: (localDirectory: string, remoteDirectory: string, options?: SyncOptions) => Promise<SyncResult>;
	// a kept connection is reused by the next command; a kept one of a jump host — when the host opens a new one
	keptConnections: () => Promise<KeptConnections>;
	// closes the shared connection of this host only, not of its jump hosts: the next command opens a new one
	disconnect: () => Promise<void>;
	close: () => Promise<void>;
}
