import { createLocalTransport } from './local-transport.ts';
import { runProcess as defaultRunProcess } from './process/index.ts';
import type { ProcessRunner } from './process/index.ts';
import { createSshTransport } from './ssh/index.ts';
import type { SshConnection } from './ssh/index.ts';
import type { Transport } from './transport.types.ts';

// This machine: `local(ctx)`, functions of vars.
export interface LocalTransportRequest {
	readonly kind: 'local';
}

export interface RemoteTransportRequest {
	readonly kind: 'remote';
	readonly hostName: string;
	// the regular or the bootstrap connection of the host, jump hosts included
	readonly connection: SshConnection;
	// already checked with `resolveControlDirectory`
	readonly controlDirectory: string;
	// `defaults.keepConnections` in the time format of ssh; absent — the masters are closed at the end of the run
	readonly keepConnections?: string;
}

// What a transport is created for. Data only, every value computed by the core: the runtime may live in another thread
// than the loaded config.
export type TransportRequest = LocalTransportRequest | RemoteTransportRequest;

// The services of runs, created by the caller of the core and used only through this interface; tests pass fakes.
export interface Runtime {
	// a new transport each time: a run closes the transports it created
	readonly createTransport: (request: TransportRequest) => Transport;
	// local processes outside a run: `ssh -O check` and `ssh -O exit` of the kept connections
	readonly runProcess: ProcessRunner;
}

const createDefaultTransport = (request: TransportRequest): Transport => {
	if (request.kind === 'local') {
		return createLocalTransport();
	}

	const { connection, controlDirectory, keepConnections } = request;

	return createSshTransport({ connection, controlDirectory, keepConnections });
};

export const createDefaultRuntime = (): Runtime => ({ createTransport: createDefaultTransport, runProcess: defaultRunProcess });

// What the caller didn't pass comes from the default runtime.
export const completeRuntime = (runtime: Partial<Runtime> = {}): Runtime => ({ ...createDefaultRuntime(), ...runtime });
