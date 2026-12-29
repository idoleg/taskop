import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { RawShell } from 'taskop-shell';
import { describe, expect, it } from 'vitest';

import type { ConnectionEndpoint } from '../../run-model/index.ts';

import { createHostTransport, isNotEstablished, isSameEndpoint } from './host-transport.ts';
import type { SshConnection } from './ssh/index.ts';
import { createTransportCommand } from './transport-command.ts';
import type { TransportCommand } from './transport-command.ts';
import { createFakeTransport } from './transport.fake.ts';
import type { FakeResponse, FakeTransport } from './transport.fake.ts';

const Refused: FakeResponse = { exitCode: 255, stderr: 'ssh: connect to host 10.0.0.1 port 22: Connection refused\n' };

const bootstrapConnection: SshConnection = { host: '10.0.0.1', port: 22, user: 'root' };
const regularConnection: SshConnection = { host: '10.0.0.1', port: 2222, user: 'root' };

const command = (script: string): TransportCommand => createTransportCommand(new RawShell([{ kind: 'code', text: script }], false));

interface Harness {
	readonly bootstrap: FakeTransport;
	readonly regular: FakeTransport;
	readonly fallbacks: (readonly [ConnectionEndpoint, ConnectionEndpoint])[];
	readonly host: ReturnType<typeof createHostTransport>;
}

const createHarness = (bootstrap = createFakeTransport(), regular = createFakeTransport()): Harness => {
	const fallbacks: (readonly [ConnectionEndpoint, ConnectionEndpoint])[] = [];
	const host = createHostTransport({
		connection: bootstrapConnection,
		regular: regularConnection,
		createTransport: (target) => (target === bootstrapConnection ? bootstrap : regular),
		onFallback: (from, to) => fallbacks.push([from, to]),
	});

	return { bootstrap, regular, fallbacks, host };
};

describe('isNotEstablished', () => {
	it.each([
		'ssh: connect to host 10.0.0.1 port 22: Connection refused',
		'ssh: connect to host 10.0.0.1 port 22: Operation timed out',
		'ssh: Could not resolve hostname web1: nodename nor servname provided',
		'kex_exchange_identification: read: Connection reset by peer',
		'Connection closed by 10.0.0.1 port 22',
		'root@10.0.0.1: Permission denied (publickey).',
	])('%s', (stderr) => {
		expect(isNotEstablished({ exitCode: 255, stdout: '', stderr })).toBe(true);
	});

	it('a command cut in the middle or exiting with 255 itself is not a failed connection', () => {
		expect(isNotEstablished({ exitCode: 255, stdout: '', stderr: 'Connection to 10.0.0.1 closed by remote host.' })).toBe(false);
		expect(isNotEstablished({ exitCode: 255, stdout: '', stderr: '' })).toBe(false);
		expect(isNotEstablished({ exitCode: 1, stdout: '', stderr: Refused.stderr ?? '' })).toBe(false);
	});
});

describe('isSameEndpoint', () => {
	it('the default port is 22, and `become` alone is the same endpoint', () => {
		expect(isSameEndpoint({ host: 'edge' }, { host: 'edge', port: 22, become: true })).toBe(true);
		expect(isSameEndpoint(bootstrapConnection, regularConnection)).toBe(false);
		expect(isSameEndpoint({ host: 'edge', user: 'root' }, { host: 'edge', user: 'deploy' })).toBe(false);
	});
});

describe('createHostTransport', () => {
	it('without a regular connection: nothing is pending, commands go to the only transport', async () => {
		const only = createFakeTransport();
		const host = createHostTransport({ connection: regularConnection, createTransport: () => only });

		await host.transport.exec(command('true'));

		expect(host.connections.pending()).toBeUndefined();
		expect(host.connections.current()).toBe('regular');
		expect(only.texts()).toEqual(['true']);
	});

	it('a bootstrap connection equal to the regular one is no bootstrap connection; one differing in become is, without a switch', () => {
		const same = createHostTransport({
			connection: regularConnection,
			regular: { ...regularConnection },
			createTransport: createFakeTransport,
		});
		const become = createHostTransport({
			connection: regularConnection,
			regular: { ...regularConnection, become: true },
			createTransport: createFakeTransport,
		});

		expect(same.connections.current()).toBe('regular');
		expect(become.connections.current()).toBe('bootstrap');
		expect(become.connections.pending()).toBeUndefined();
	});

	it('a bootstrap connection that is not established: the command runs over the regular one, which stays', async () => {
		const { bootstrap, regular, fallbacks, host } = createHarness(createFakeTransport().on(() => true, Refused));

		const first = await host.transport.exec(command('echo one'));

		await host.transport.exec(command('echo two'));

		expect(first.exitCode).toBe(0);
		expect(bootstrap.texts()).toEqual(['echo one']);
		expect(regular.texts()).toEqual(['echo one', 'echo two']);
		expect(fallbacks).toEqual([[
			{ host: '10.0.0.1', port: 22, user: 'root' },
			{ host: '10.0.0.1', port: 2222, user: 'root' },
		]]);
		expect(host.connections.pending()).toBeUndefined();
		expect(host.current()).toBe(regularConnection);
	});

	it('a command that failed with 255 on its own is not repeated', async () => {
		const { regular, fallbacks, host } = createHarness(createFakeTransport().on('exit', { exitCode: 255, stderr: 'boom\n' }));

		const result = await host.transport.exec(command('exit 255'));

		expect(result).toMatchObject({ exitCode: 255, stderr: 'boom\n' });
		expect(regular.calls).toEqual([]);
		expect(fallbacks).toEqual([]);
	});

	it('both connections down (a rebooting host): the result of the bootstrap one, and it stays current', async () => {
		const { fallbacks, host } = createHarness(
			createFakeTransport().on(() => true, Refused),
			createFakeTransport().on(() => true, { exitCode: 255, stderr: 'ssh: connect to host 10.0.0.1 port 2222: Connection refused' }),
		);

		const result = await host.transport.exec(command('true'), { multiplex: false });

		expect(result.stderr).toBe(Refused.stderr);
		expect(fallbacks).toEqual([]);
		expect(host.connections.pending()).toBeDefined();
	});

	it('the pending switch closes the shared connection of the bootstrap transport and moves the commands', async () => {
		const { bootstrap, regular, fallbacks, host } = createHarness();
		const pending = host.connections.pending();

		expect(pending).toMatchObject({ from: { port: 22 }, to: { port: 2222 } });
		expect(pending?.transport).toBe(regular);

		await pending?.switch();
		await host.transport.exec(command('echo after'));
		await host.transport.disconnect();

		expect(bootstrap.calls).toEqual([{ kind: 'disconnect' }]);
		expect(regular.calls).toEqual([
			{ kind: 'exec', text: 'echo after', script: 'echo after', input: undefined },
			{ kind: 'disconnect' },
		]);
		expect(fallbacks).toEqual([]);
		expect(host.connections.pending()).toBeUndefined();
	});

	it('sync picks the connection first while the switch is pending', async () => {
		const { bootstrap, regular, host } = createHarness(createFakeTransport().on(() => true, Refused));

		await host.transport.sync('/local', '/remote');

		expect(bootstrap.calls.map((call) => call.kind)).toEqual(['exec']);
		expect(regular.calls.map((call) => call.kind)).toEqual(['exec', 'sync']);
	});

	it('download picks the connection before streaming binary stdout', async () => {
		const { bootstrap, regular, host } = createHarness(createFakeTransport().on(() => true, Refused));
		const directory = await mkdtemp(path.join(os.tmpdir(), 'taskop-host-download-'));

		try {
			await host.transport.download(command('tar -czf - /var/lib/app'), path.join(directory, 'archive.tar.gz.part'));

			expect(bootstrap.calls.map((call) => call.kind)).toEqual(['exec']);
			expect(regular.calls.map((call) => call.kind)).toEqual(['exec', 'download']);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it('close closes every transport it created', async () => {
		const { bootstrap, regular, host } = createHarness();

		host.connections.pending();
		await host.transport.close();

		expect(bootstrap.isClosed()).toBe(true);
		expect(regular.isClosed()).toBe(true);
	});
});
