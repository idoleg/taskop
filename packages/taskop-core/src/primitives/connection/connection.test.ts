import { describe, expect, it } from 'vitest';

import { createTestContext } from '../../runner/testing/context.fake.ts';
import { nonInteractive } from '../../services/index.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import type { FakeResponse } from '../../services/transport/transport.fake.ts';
import { reboot } from '../reboot/index.ts';
import { answerRebootStatus } from '../reboot/reboot-status.fake.ts';
import { remote } from '../remote/index.ts';

import { RegularConnectionError } from './connection-errors.ts';
import { connection } from './connection.ts';

const Fast = { interval: '1ms', timeout: '3ms' };

const Refused: FakeResponse = { exitCode: 255, stderr: 'ssh: connect to host test-host port 2222: Connection refused\n' };

// answers in order; the last one repeats
const inOrder = (...responses: readonly FakeResponse[]): (() => FakeResponse) => {
	let index = 0;

	return () => {
		const response = responses[Math.min(index, responses.length - 1)];

		index += 1;

		return response;
	};
};

describe('connection(ctx).current', () => {
	it('without --bootstrap: regular, and ctx.host has no bootstrap connection', () => {
		const { ctx } = createTestContext();

		expect(connection(ctx).current()).toBe('regular');
		expect(ctx.host.bootstrapConnection).toBeUndefined();
	});

	it('--bootstrap: bootstrap until useRegular, while ctx.host keeps both connections', async () => {
		const { ctx } = createTestContext({ regularTransport: createFakeTransport(), connection: { port: 2222 } });

		expect(ctx.host.bootstrapConnection).toEqual({ host: 'test-host', port: 22, become: false });
		expect(connection(ctx).current()).toBe('bootstrap');

		await connection(ctx).useRegular(Fast);

		expect(connection(ctx).current()).toBe('regular');
		expect(ctx.host.connection.port).toBe(2222);
	});

	it('a bootstrap connection that differs only in become: bootstrap for the whole run, nothing to switch to', async () => {
		const bootstrap = createFakeTransport();
		const { ctx } = createTestContext({
			transport: bootstrap,
			regularTransport: createFakeTransport(),
			connection: { become: true },
			bootstrapConnection: { become: false },
		});

		expect(ctx.host.bootstrapConnection).toEqual({ host: 'test-host', port: 22, become: false });
		expect((await connection(ctx).useRegular()).status).toBe('ok');
		expect(connection(ctx).current()).toBe('bootstrap');
		expect(bootstrap.calls).toEqual([]);
	});
});

describe('connection(ctx).useRegular', () => {
	it('without --bootstrap: ok without commands', async () => {
		const transport = createFakeTransport();
		const { ctx } = createTestContext({ transport });

		const result = await connection(ctx).useRegular();

		expect(result.status).toBe('ok');
		expect(transport.calls).toEqual([]);
	});

	it('probes the regular connection without multiplexing, closes the bootstrap master and moves the commands', async () => {
		const bootstrap = createFakeTransport();
		const regular = createFakeTransport();
		const { ctx, events } = createTestContext({ transport: bootstrap, regularTransport: regular, connection: { port: 2222 } });

		const result = await connection(ctx).useRegular(Fast);

		await remote(ctx)`echo after`;

		expect(result.status).toBe('changed');
		expect(bootstrap.calls).toEqual([{ kind: 'disconnect' }]);
		expect(regular.calls).toEqual([
			{ kind: 'exec', text: 'true', script: 'true', input: undefined, multiplex: false },
			{ kind: 'exec', text: 'echo after', script: 'echo after', input: undefined },
		]);
		expect(events.filter((event) => event.type === 'host.reconnected')).toMatchObject([{
			hostName: 'test-host',
			taskId: 'test:task',
			from: { host: 'test-host', port: 22 },
			to: { host: 'test-host', port: 2222 },
			reason: 'useRegular',
		}]);
		expect((await connection(ctx).useRegular()).status).toBe('ok');
	});

	it('retries while sshd is restarting', async () => {
		const regular = createFakeTransport().on('true', inOrder(Refused, Refused, {}));
		const { ctx } = createTestContext({ regularTransport: regular, connection: { port: 2222 } });

		const result = await connection(ctx).useRegular({ interval: '1ms', timeout: '1m' });

		expect(result.status).toBe('changed');
		expect(regular.texts()).toEqual(['true', 'true', 'true']);
	});

	it('the regular connection doesn\'t answer: fails, and the commands stay on the bootstrap one', async () => {
		const bootstrap = createFakeTransport();
		const regular = createFakeTransport().on(() => true, Refused);
		const { ctx, events } = createTestContext({ transport: bootstrap, regularTransport: regular, connection: { port: 2222 } });

		const failure = connection(ctx).useRegular(Fast);

		await expect(failure).rejects.toBeInstanceOf(RegularConnectionError);
		await expect(failure).rejects.toMatchObject({
			code: 'core.connection.regular-timeout',
			details: {
				hostName: 'test-host',
				endpoint: 'test-host:2222',
				timeout: '3ms',
				stderr: expect.stringContaining('ssh: connect to host'),
			},
		});
		await remote(ctx)`echo still`;

		expect(regular.texts()).toEqual(['true', 'true', 'true']);
		expect(bootstrap.calls).toEqual([{ kind: 'exec', text: 'echo still', script: 'echo still', input: undefined }]);
		expect(events.some((event) => event.type === 'host.reconnected')).toBe(false);
	});

	it('a rejected key fails at once: retries would be failed logins for fail2ban', async () => {
		const regular = createFakeTransport()
			.on(() => true, { exitCode: 255, stderr: 'root@test-host: Permission denied (publickey).\n' });
		const { ctx } = createTestContext({ regularTransport: regular, connection: { port: 2222 } });

		await expect(connection(ctx).useRegular({ interval: '1ms', timeout: '1m' }))
			.rejects
			.toMatchObject({
				code: 'core.connection.regular-rejected',
				details: { hostName: 'test-host', endpoint: 'test-host:2222', stderr: 'root@test-host: Permission denied (publickey).' },
			});
		expect(regular.texts()).toEqual(['true']);
	});

	it('a changed host key fails at once, with the new fingerprint and how to drop the old key', async () => {
		const stderr = [
			'@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@',
			'@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @',
			'@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@',
			'The fingerprint for the ED25519 key sent by the remote host is',
			'SHA256:BRxBj0Zlh+RrN+oJSmBW74kRGHoqHNojCElBDUb7awM.',
			'Add correct host key in /home/me/.ssh/known_hosts to get rid of this message.',
			'Offending ECDSA key in /home/me/.ssh/known_hosts:3',
			'Host key for [test-host]:2222 has changed and you have requested strict checking.',
			'Host key verification failed.',
			'',
		].join('\n');
		const regular = createFakeTransport().on(() => true, { exitCode: 255, stderr });
		const { ctx } = createTestContext({ regularTransport: regular, connection: { port: 2222 } });

		await expect(connection(ctx).useRegular({ interval: '1ms', timeout: '1m' })).rejects.toMatchObject({
			code: 'core.connection.regular-host-key',
			details: {
				hostName: 'test-host',
				endpoint: 'test-host:2222',
				knownHostsName: '[test-host]:2222',
				fingerprint: 'SHA256:BRxBj0Zlh+RrN+oJSmBW74kRGHoqHNojCElBDUb7awM',
				offending: '/home/me/.ssh/known_hosts:3',
			},
		});
		expect(regular.texts()).toEqual(['true']);
	});

	it('--check: would-change without probing or switching', async () => {
		const bootstrap = createFakeTransport();
		const regular = createFakeTransport();
		const { ctx } = createTestContext({
			transport: bootstrap,
			regularTransport: regular,
			connection: { port: 2222 },
			mode: { check: true },
		});

		const result = await connection(ctx).useRegular();

		expect(result.status).toBe('would-change');
		expect([...bootstrap.calls, ...regular.calls]).toEqual([]);
	});

	it('after a fallback of the transport: ok', async () => {
		const bootstrap = createFakeTransport()
			.on(() => true, { exitCode: 255, stderr: 'ssh: connect to host test-host port 22: Connection refused' });
		const regular = createFakeTransport();
		const { ctx, events } = createTestContext({ transport: bootstrap, regularTransport: regular, connection: { port: 2222 } });

		await remote(ctx)`echo first`;

		expect((await connection(ctx).useRegular()).status).toBe('ok');
		expect(regular.texts()).toEqual(['echo first']);
		expect(events.filter((event) => event.type === 'host.reconnected')).toMatchObject([{ reason: 'fallback' }]);
	});

	it('a reboot after the switch waits for the host over the regular connection', async () => {
		const bootstrap = createFakeTransport();
		const regular = answerRebootStatus(createFakeTransport()
			.on('boot_id', inOrder({ stdout: 'old\n' }, Refused, { stdout: 'new\n' }))
			.on('is-system-running', { stdout: 'running\n' }));
		const { ctx } = createTestContext({
			transport: bootstrap,
			regularTransport: regular,
			connection: { port: 2222 },
			interaction: nonInteractive({ yes: true }),
		});

		await connection(ctx).useRegular(Fast);
		await reboot(ctx).now(Fast);

		expect(bootstrap.calls).toEqual([{ kind: 'disconnect' }]);
		expect(regular.texts().filter((script) => script.includes('boot_id'))).toHaveLength(3);
		expect(regular.calls.filter((call) => call.kind === 'disconnect')).toHaveLength(1);
	});
});
