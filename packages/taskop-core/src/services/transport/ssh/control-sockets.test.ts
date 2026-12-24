import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ProcessRunner } from '../process/index.ts';

import { closeControlSockets, listControlSockets } from './control-sockets.ts';

const Hash = 'a'.repeat(40);

describe('control sockets', () => {
	let directory: string;
	const calls: string[][] = [];

	// `ssh -O check` answers for the masters still running: the sockets of web1 and web2
	const runProcess: ProcessRunner = async (_, args) => {
		calls.push([...args]);

		const socket = args.find((arg) => arg.startsWith('ControlPath=')) ?? '';

		return { exitCode: /\/(web1|web2)-/.test(socket) ? 0 : 255, stdout: '', stderr: '' };
	};

	beforeEach(async () => {
		directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-cm-'));
		calls.length = 0;

		await Promise.all([
			`web1-${Hash}`,
			`web1-${'b'.repeat(40)}`,
			`web2-${Hash}`,
			`edge-gateway-${Hash}`,
			// a socket ssh is still creating, one of an older taskop without the host
			`web1-${Hash}.Xa8f3kQ0pL2mZ9rT`,
			Hash,
		].map(async (name) => writeFile(path.join(directory, name), '')));
	});

	afterEach(async () => {
		await rm(directory, { recursive: true, force: true });
	});

	it('lists the live masters by host and removes the dead sockets', async () => {
		const sockets = await listControlSockets(directory, runProcess);

		expect(sockets.map((socket) => socket.hostName).sort()).toEqual(['web1', 'web1', 'web2']);
		expect(calls.every((args) => args[0] === '-O' && args[1] === 'check')).toBe(true);
		expect(await readdir(directory)).not.toContain(`edge-gateway-${Hash}`);
	});

	it('closes the masters of the given hosts only', async () => {
		const closed = await closeControlSockets(directory, ['web2'], runProcess);

		expect(closed.map((socket) => socket.hostName)).toEqual(['web2']);
		expect(calls.filter((args) => args[1] === 'exit')).toEqual([
			['-O', 'exit', '-o', `ControlPath=${path.join(directory, `web2-${Hash}`)}`, 'web2'],
		]);
	});

	it('no directory yet — no connections', async () => {
		expect(await listControlSockets(path.join(directory, 'missing'), runProcess)).toEqual([]);
	});
});
