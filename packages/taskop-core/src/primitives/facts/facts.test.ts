import { ProgramNotFound } from 'taskop-shell';
import { fixture } from 'taskop-shell/testing';
import { describe, expect, it } from 'vitest';

import { createTestContext } from '../../runner/testing/context.fake.ts';
import { createFakeTransport } from '../../services/transport/transport.fake.ts';

import { answerFacts } from './facts-host.fake.ts';
import type { FactAnswers } from './facts-host.fake.ts';
import { facts } from './facts.ts';
import type { HostFacts } from './facts.types.ts';

// The parsing of every fact: the commands of `taskop-shell`; here — how the core puts them together.

const FactCommandCount = 14;

const missing = { exitCode: ProgramNotFound, stderr: 'command not found' };

const factsOf = async (answers: FactAnswers = {}): Promise<HostFacts> => {
	const { ctx } = createTestContext({ transport: answerFacts(createFakeTransport(), answers) });

	return facts(ctx);
};

describe('facts', () => {
	it('a container with docker: every fact from its own command', async () => {
		expect(await factsOf()).toEqual({
			os: { id: 'debian', versionId: '12', versionCodename: 'bookworm' },
			arch: 'arm64',
			hostname: 'taskop-fixtures',
			kernel: '7.0.14-linuxkit',
			user: { name: 'root', home: '/root', uid: 0 },
			cpus: 10,
			memory: { totalBytes: 8_124_516 * 1024, swapBytes: 1_048_572 * 1024 },
			virtualization: 'docker',
			model: null,
			network: {
				interfaces: [
					{ name: 'lo', ipv4: ['127.0.0.1'], ipv6: ['::1'] },
					{ name: 'eth0', ipv4: ['172.17.0.6'], ipv6: [] },
					{ name: 'docker0', ipv4: ['172.18.0.1'], ipv6: [] },
					{ name: 'br-0123456789ab', ipv4: ['172.19.0.1'], ipv6: ['fe80::1'] },
					{ name: 'vethe139e20', ipv4: [], ipv6: ['fe80::2'] },
					{ name: 'veth40c35c7', ipv4: [], ipv6: ['fe80::3'] },
				],
				defaultRoute: { interface: 'eth0', gateway: '172.17.0.1' },
			},
			privateIps: ['172.17.0.6', '172.18.0.1', '172.19.0.1'],
			timezone: 'Etc/UTC',
			rootFs: { source: 'overlay', fsType: 'overlay' },
			docker: {
				version: '29.8.2',
				composeVersion: '5.6.0',
				logDriver: 'local',
				storageDriver: 'overlayfs',
				rootDir: '/var/lib/docker',
			},
		});
	});

	it('the tools that may be missing give null, not an error; the architecture then comes from the kernel', async () => {
		expect(await factsOf({
			osRelease: { exitCode: 1 },
			dpkgArchitecture: missing,
			nproc: missing,
			systemdDetectVirt: missing,
			timedatectlShow: missing,
			findmnt: missing,
			dockerInfo: missing,
			dockerComposeVersion: missing,
			ipAddresses: missing,
			ipDefaultRoutes: missing,
		})).toMatchObject({
			os: { id: '', versionId: '', versionCodename: '' },
			arch: 'aarch64',
			cpus: null,
			virtualization: null,
			timezone: null,
			rootFs: null,
			docker: null,
			network: { interfaces: [], defaultRoute: null },
			privateIps: [],
		});
	});

	it('docker without compose: the version of compose is null', async () => {
		expect((await factsOf({ dockerComposeVersion: { exitCode: 1 } })).docker)
			.toMatchObject({ version: '29.8.2', composeVersion: null });
	});

	it('a Raspberry Pi: the board, bare metal, the user of the connection', async () => {
		expect(await factsOf({
			invokingUser: { stdout: fixture('invoking-user/deploy') },
			systemdDetectVirt: { exitCode: 1, stdout: fixture('systemd-detect-virt/none') },
			procDeviceTreeModel: { stdout: fixture('proc/device-tree-model.raspberry-pi') },
			ipAddresses: { stdout: fixture('ip/addresses/raspberry-pi') },
			ipDefaultRoutes: { stdout: fixture('ip/default-routes/raspberry-pi') },
		})).toMatchObject({
			model: 'Raspberry Pi 4 Model B Rev 1.1',
			virtualization: 'none',
			user: { name: 'deploy', home: '/home/deploy', uid: 1000 },
			network: { defaultRoute: { interface: 'eth0', gateway: '192.168.1.1' } },
		});
	});

	it('a virtual machine: of two default routes the first wins, a public address is not private', async () => {
		const hostFacts = await factsOf({
			ipAddresses: { stdout: fixture('ip/addresses/kvm-public-ip') },
			ipDefaultRoutes: { stdout: fixture('ip/default-routes/kvm-public-ip') },
		});

		expect(hostFacts.network.defaultRoute).toEqual({ interface: 'eth0', gateway: '203.0.113.1' });
		expect(hostFacts.privateIps).toEqual(['192.168.1.11', '172.17.0.1', '172.30.0.1']);
	});

	it('an empty time zone is null', async () => {
		expect((await factsOf({ timedatectlShow: { stdout: 'Timezone=\nNTP=no\n' } })).timezone).toBeNull();
	});

	it('gathers on first use with read-only quiet commands and caches them per host', async () => {
		const transport = answerFacts(createFakeTransport());
		const fakeRun = createTestContext({ transport });

		const first = await facts(fakeRun.ctx);
		const second = await facts(fakeRun.createContext('task', 'base:next'));
		const started = fakeRun.events.filter((event) => event.type === 'command.started');

		expect(second).toBe(first);
		expect(transport.calls).toHaveLength(FactCommandCount);
		expect(started.every((event) => event.readOnly)).toBe(true);
		expect(fakeRun.events.filter((event) => event.type === 'command.output').every((event) => event.quiet)).toBe(true);
	});

	it('works in preflight', async () => {
		const { ctx } = createTestContext({ kind: 'preflight', transport: answerFacts(createFakeTransport()) });

		expect((await facts(ctx)).os.id).toBe('debian');
	});

	it('retries after a failed gathering', async () => {
		let attempts = 0;
		const transport = answerFacts(createFakeTransport(), {
			uname: () => {
				attempts += 1;

				return attempts === 1 ? { exitCode: 255, stderr: 'connection reset' } : { stdout: fixture('uname/container') };
			},
		});
		const { ctx } = createTestContext({ transport });

		await expect(facts(ctx)).rejects.toMatchObject({ details: { stderrTail: 'connection reset' } });
		expect((await facts(ctx)).hostname).toBe('taskop-fixtures');
	});
});
