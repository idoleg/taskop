import { mkdir } from 'node:fs/promises';

import { limitConcurrency } from '../../../shared/index.ts';

import { runProcess as defaultRunProcess } from '../process/index.ts';
import type { ProcessEnvironment, ProcessRunner } from '../process/index.ts';
import { downloadViaProcess, syncViaRsync } from '../transfer/index.ts';
import { toBashCommand, toBashStdinCommand, toStrictScript } from '../transport-command.ts';
import type { KeptConnections, SyncResult, Transport } from '../transport.types.ts';

import {
	buildSshControlArguments,
	buildSshExecArguments,
	buildSshRsyncTarget,
	collectJumpHosts,
	MaxParallelChannels,
	RunControlPersist,
} from './ssh-args.ts';
import type { SshConnection, SshControl } from './ssh-args.ts';

export interface SshTransportOptions {
	connection: SshConnection;
	// already checked with `resolveControlDirectory`
	controlDirectory: string;
	// `keepConnections` of the config in the time format of ssh: `close` leaves the masters for the next runs;
	// absent — they are closed at the end of the run
	keepConnections?: string;
	// commands through the master at once, `MaxParallelChannels` by default
	maxParallelChannels?: number;
	runProcess?: ProcessRunner;
}

// ssh sends `LANG` and `LC_*` to the host (`SendEnv` of the stock ssh_config, `AcceptEnv` of the stock sshd_config).
// macOS sets `LC_CTYPE=UTF-8`, a locale Linux doesn't have, and every perl on the host (apt, needrestart) warns
// about it; without them the host uses its own locale.
export const withoutLocale = (environment: ProcessEnvironment): ProcessEnvironment =>
	Object.fromEntries(Object.entries(environment).filter(([key]) => key !== 'LANG' && !key.startsWith('LC_')));

export const createSshTransport = (transportOptions: SshTransportOptions): Transport => {
	const {
		connection,
		controlDirectory,
		keepConnections,
		maxParallelChannels = MaxParallelChannels,
		runProcess: runAny = defaultRunProcess,
	} = transportOptions;
	const control: SshControl = { directory: controlDirectory, persist: keepConnections ?? RunControlPersist };
	// every command, download and rsync through the master is a channel of it
	const throughMaster = limitConcurrency(maxParallelChannels);
	const runProcess: ProcessRunner = async (command, args, processOptions) =>
		runAny(command, args, { ...processOptions, env: withoutLocale(process.env) });
	let controlDirectoryReady: Promise<unknown> | undefined;

	const prepare = async (): Promise<unknown> => {
		if (controlDirectoryReady === undefined) {
			controlDirectoryReady = mkdir(controlDirectory, { recursive: true, mode: 0o700 });
		}

		return controlDirectoryReady;
	};

	const exec: Transport['exec'] = async (command, options) => {
		await prepare();

		const execArguments = (remoteCommand: string): string[] =>
			buildSshExecArguments(connection, control, remoteCommand, { multiplex: options?.multiplex });
		const run = async (): ReturnType<Transport['exec']> => {
			if (command.viaStdin) {
				return runProcess('ssh', execArguments(toBashStdinCommand(connection.become)), {
					...options,
					input: toStrictScript(command.script),
				});
			}

			return runProcess('ssh', execArguments(toBashCommand(command.script, connection.become)), options);
		};

		// a connection of its own (`multiplex: false`) takes no channel of the master
		if (options?.multiplex === false) {
			return run();
		}

		return throughMaster(run);
	};
	const download: Transport['download'] = async (command, localPath, options) => {
		await prepare();

		return throughMaster(async () => downloadViaProcess(
			runProcess,
			'ssh',
			buildSshExecArguments(connection, control, toBashCommand(command.script, connection.become)),
			localPath,
			options,
		));
	};

	// a missing master is not an error
	const disconnect = async (hostConnection: SshConnection): Promise<void> => {
		await runProcess('ssh', buildSshControlArguments(hostConnection, controlDirectory, 'exit'));
	};
	// a jump host has its own socket in the same directory: our ProxyCommand opens it with the same ControlPath
	const isMasterRunning = async (hostConnection: SshConnection): Promise<boolean> => {
		const { exitCode } = await runProcess('ssh', buildSshControlArguments(hostConnection, controlDirectory, 'check'));

		return exitCode === 0;
	};

	return {
		exec,
		download,
		keptConnections: async (): Promise<KeptConnections> => {
			const jumpHosts = collectJumpHosts(connection);
			const [host, ...kept] = await Promise.all([connection, ...jumpHosts].map(isMasterRunning));

			return {
				host,
				jumpHosts: jumpHosts.map((jumpHost, index) => ({ name: jumpHost.name ?? jumpHost.host, kept: kept[index] ?? false })),
			};
		},
		sync: async (localDirectory, remoteDirectory, options): Promise<SyncResult> => {
			await prepare();

			return throughMaster(async () => (
				syncViaRsync(runProcess, localDirectory, buildSshRsyncTarget(connection, control, remoteDirectory), options)
			));
		},
		// `reboot` and the switch to the regular connection drop the master even when the run keeps connections
		disconnect: async (): Promise<void> => disconnect(connection),
		// without a signal: sockets must be closed even after Ctrl+C.
		// Jump hosts are closed too: their masters were started by our ProxyCommand.
		close: async (): Promise<void> => {
			if (keepConnections === undefined) {
				await Promise.all([connection, ...collectJumpHosts(connection)].map(disconnect));
			}
		},
	};
};
