import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';

import { runProcess as defaultRunProcess } from '../process/index.ts';
import type { ProcessRunner } from '../process/index.ts';

export interface ControlSocket {
	readonly hostName: string;
	readonly path: string;
}

// `<host>-<hash of %C>` (`controlPathOf`); temporary `….XXXXXXXXXXXXXXXX` sockets of ssh and old ones without a host don't match
const SocketNamePattern = /^(.+)-[\da-f]{40}$/;

const readSocketNames = async (directory: string): Promise<string[]> => {
	try {
		return await readdir(directory);
	} catch {
		// no directory yet — no connections
		return [];
	}
};

// With a literal ControlPath the destination only satisfies the syntax of ssh: the master is found by the path.
const control = async (runProcess: ProcessRunner, command: 'check' | 'exit', socket: ControlSocket): Promise<boolean> => {
	const result = await runProcess('ssh', ['-O', command, '-o', `ControlPath=${socket.path}`, socket.hostName]);

	return result.exitCode === 0;
};

// The masters still running, by host; a socket whose master is gone is removed on the way.
export const listControlSockets = async (directory: string, runProcess: ProcessRunner = defaultRunProcess): Promise<ControlSocket[]> => {
	const sockets = (await readSocketNames(directory)).flatMap((name) => {
		const match = SocketNamePattern.exec(name);

		return match ? [{ hostName: match[1], path: path.join(directory, name) }] : [];
	});
	const alive = await Promise.all(sockets.map(async (socket) => {
		if (await control(runProcess, 'check', socket)) {
			return [socket];
		}

		await rm(socket.path, { force: true });

		return [];
	}));

	return alive.flat();
};

// `hostNames` absent — every host; the masters of a host behind a jump host stay apart from the jump host's own.
export const closeControlSockets = async (
	directory: string,
	hostNames: readonly string[] | undefined,
	runProcess: ProcessRunner = defaultRunProcess,
): Promise<ControlSocket[]> => {
	const sockets = (await listControlSockets(directory, runProcess))
		.filter((socket) => hostNames === undefined || hostNames.includes(socket.hostName));

	await Promise.all(sockets.map(async (socket) => control(runProcess, 'exit', socket)));

	return sockets;
};
