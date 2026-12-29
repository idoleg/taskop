import { runProcess as defaultRunProcess } from './process/index.ts';
import type { ProcessRunner } from './process/index.ts';
import { downloadViaProcess, syncViaRsync } from './transfer/index.ts';
import { toStrictScript } from './transport-command.ts';
import type { KeptConnections, Transport } from './transport.types.ts';

export interface LocalTransportOptions {
	runProcess?: ProcessRunner;
}

// Commands on the machine running `taskop`, with the same bash strictness as on hosts.
export const createLocalTransport = ({ runProcess = defaultRunProcess }: LocalTransportOptions = {}): Transport => {
	const exec: Transport['exec'] = async (command, options) => (
		command.viaStdin
			? runProcess('bash', ['-s'], { ...options, input: toStrictScript(command.script) })
			: runProcess('bash', ['-c', toStrictScript(command.script)], options)
	);
	const download: Transport['download'] = async (command, localPath, options) => (
		downloadViaProcess(runProcess, 'bash', ['-c', toStrictScript(command.script)], localPath, options)
	);

	return {
		exec,
		download,
		sync: async (sourceDirectory, targetDirectory, options) => (
			syncViaRsync(runProcess, sourceDirectory, { destination: targetDirectory }, options)
		),
		// nothing to connect to
		keptConnections: async (): Promise<KeptConnections> => Promise.resolve({ host: false, jumpHosts: [] }),
		disconnect: async (): Promise<void> => Promise.resolve(),
		close: async (): Promise<void> => Promise.resolve(),
	};
};
