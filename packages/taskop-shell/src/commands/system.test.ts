import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { OutputFormatError } from '../output/index.ts';
import { toScript } from '../shell/index.ts';
import { fixture } from '../testing.ts';

import { ProgramNotFound } from './command.constants.ts';
import { dockerComposeVersion, dockerInfo } from './docker/index.ts';
import { dpkgArchitecture } from './dpkg/index.ts';
import { findmnt } from './findmnt/index.ts';
import { invokingUser } from './invoking-user/index.ts';
import { ipAddresses, ipDefaultRoutes } from './ip/index.ts';
import { nproc } from './nproc/index.ts';
import { osRelease } from './os-release/index.ts';
import { procDeviceTreeModel, procMeminfo } from './proc/index.ts';
import { systemdDetectVirt } from './systemd-detect-virt/index.ts';
import { timedatectlShow } from './timedatectl/index.ts';
import { uname } from './uname/index.ts';

// The commands that describe the system: `facts(ctx)` of the core gathers its facts from them.

const output = (stdout: string, exitCode = 0): { stdout: string; stderr: string; exitCode: number } => ({ stdout, stderr: '', exitCode });

const missing = output('', ProgramNotFound);

describe('osRelease', () => {
	it('the system and its suite', () => {
		expect(osRelease.parse(output(fixture('os-release/debian')))).toEqual({
			id: 'debian',
			versionId: '12',
			versionCodename: 'bookworm',
			prettyName: 'Debian GNU/Linux 12 (bookworm)',
		});
	});

	it('no file — null, a missing key — an empty string', () => {
		expect(osRelease.parse(output('', 1))).toBeNull();
		expect(osRelease.parse(output('ID=alpine\n'))).toMatchObject({ id: 'alpine', versionCodename: '' });
	});
});

describe('uname', () => {
	it('the name, the kernel and the machine', () => {
		expect(uname.parse(output(fixture('uname/container'))))
			.toEqual({ nodename: 'taskop-fixtures', kernelRelease: '7.0.14-linuxkit', machine: 'aarch64' });
	});

	it('another number of fields is an error', () => {
		expect(() => uname.parse(output('host\n'))).toThrow(OutputFormatError);
	});
});

describe('a single value', () => {
	it('dpkg, nproc, systemd-detect-virt', () => {
		expect(dpkgArchitecture.parse(output(fixture('dpkg/architecture.arm64')))).toBe('arm64');
		expect(nproc.parse(output(fixture('nproc/container')))).toBe(10);
		expect(systemdDetectVirt.parse(output(fixture('systemd-detect-virt/docker')))).toBe('docker');
		expect(systemdDetectVirt.parse(output(fixture('systemd-detect-virt/kvm')))).toBe('kvm');
	});

	it('bare metal is `none` with code 1', () => {
		expect(systemdDetectVirt.exitCodes).toContain(1);
		expect(systemdDetectVirt.parse(output(fixture('systemd-detect-virt/none'), 1))).toBe('none');
	});

	it('the model of the board; without a device tree — null', () => {
		expect(procDeviceTreeModel.parse(output(fixture('proc/device-tree-model.raspberry-pi')))).toBe('Raspberry Pi 4 Model B Rev 1.1');
		expect(procDeviceTreeModel.parse(output('', 1))).toBeNull();
	});

	it('nproc that prints no number is an error', () => {
		expect(() => nproc.parse(output('many\n')))
			.toThrow(expect.objectContaining({ code: 'shell.output.not-number', details: { field: 'nproc' } }));
	});
});

describe('a missing program is an answer: null', () => {
	it.each([
		['dpkgArchitecture', dpkgArchitecture],
		['invokingUser', invokingUser],
		['nproc', nproc],
		['systemdDetectVirt', systemdDetectVirt],
		['timedatectlShow', timedatectlShow],
		['dockerInfo', dockerInfo],
		['dockerComposeVersion', dockerComposeVersion],
		['ipAddresses', ipAddresses],
		['ipDefaultRoutes', ipDefaultRoutes],
	] as const)('%s', (_, command) => {
		expect(command.exitCodes).toContain(ProgramNotFound);
		expect(command.parse(missing)).toBeNull();
	});

	it('findmnt', () => {
		expect(findmnt.parse(missing, '/')).toBeNull();
	});
});

describe('invokingUser', () => {
	it('a line of passwd', () => {
		expect(invokingUser.parse(output(fixture('invoking-user/root'))))
			.toEqual({ name: 'root', uid: 0, gid: 0, home: '/root', shell: '/bin/bash' });
		expect(invokingUser.parse(output(fixture('invoking-user/deploy'))))
			.toEqual({ name: 'deploy', uid: 1000, gid: 1000, home: '/home/deploy', shell: '/bin/bash' });
	});

	it('not in passwd — null; a broken line — an error', () => {
		expect(invokingUser.parse(output('', 2))).toBeNull();
		expect(() => invokingUser.parse(output('root:x:0\n'))).toThrow(OutputFormatError);
	});

	describe('through bash', () => {
		// a fake getent prints a passwd line for whatever user it is asked about
		const runAs = (environment: Record<string, string>): string => {
			const directory = mkdtempSync(path.join(tmpdir(), 'taskop-invoking-user-'));

			writeFileSync(
				path.join(directory, 'getent'),
				['#!/bin/sh', 'echo "$2:x:1000:1000::/home/$2:/bin/bash"'].join('\n'),
				{ mode: 0o755 },
			);

			try {
				return execFileSync('bash', ['-c', toScript(invokingUser.build())], {
					env: { PATH: `${directory}:${process.env.PATH ?? ''}`, ...environment },
				}).toString();
			} finally {
				rmSync(directory, { recursive: true, force: true });
			}
		};

		it('with sudo: the one who called sudo, not root', () => {
			expect(invokingUser.parse(output(runAs({ SUDO_USER: 'deploy' })))?.name).toBe('deploy');
		});

		it('without sudo: the user running the command', () => {
			expect(invokingUser.parse(output(runAs({})))?.name).toBe(execFileSync('id', ['-un']).toString().trim());
		});
	});
});

describe('procMeminfo', () => {
	it('the memory and the swap in bytes', () => {
		expect(procMeminfo.parse(output(fixture('proc/meminfo.container')))).toEqual({
			totalBytes: 8_124_516 * 1024,
			availableBytes: 7_381_480 * 1024,
			swapTotalBytes: 1_048_572 * 1024,
		});
	});

	it('a missing field is an error', () => {
		expect(() => procMeminfo.parse(output('MemTotal: 1 kB\n')))
			.toThrow(expect.objectContaining({ code: 'shell.output.not-number', details: { field: 'MemAvailable' } }));
	});
});

describe('timedatectlShow', () => {
	it('the zone and NTP', () => {
		expect(timedatectlShow.parse(output(fixture('timedatectl/show.container'))))
			.toEqual({ timezone: 'Etc/UTC', ntp: false, ntpSynchronized: false });
	});

	it('without systemd-timedated — null', () => {
		expect(timedatectlShow.parse(output('', 1))).toBeNull();
	});
});

describe('findmnt', () => {
	it('the filesystem of a path', () => {
		expect(findmnt.build('/').text).toBe('findmnt -J -o SOURCE,FSTYPE,OPTIONS --target /');
		expect(findmnt.parse(output(fixture('findmnt/overlay')), '/'))
			.toMatchObject({ source: 'overlay', fsType: 'overlay', options: expect.arrayContaining(['rw', 'relatime']) });
	});

	it('a btrfs subvolume keeps its path in the source', () => {
		const stdout = '{"filesystems": [{"source": "/dev/sda2[/@]", "fstype": "btrfs", "options": "rw,noatime"}]}';

		expect(findmnt.parse(output(stdout), '/')).toEqual({ source: '/dev/sda2[/@]', fsType: 'btrfs', options: ['rw', 'noatime'] });
	});
});

describe('docker', () => {
	it('the daemon', () => {
		expect(dockerInfo.parse(output(fixture('docker/info.json-desktop'))))
			.toEqual({ version: '29.8.2', logDriver: 'local', storageDriver: 'overlayfs', rootDir: '/var/lib/docker' });
	});

	it('no daemon or no access — null', () => {
		expect(dockerInfo.parse(output(fixture('docker/info.not-running'), 1))).toBeNull();
	});

	it('the version of compose without `v`', () => {
		expect(dockerComposeVersion.parse(output(fixture('docker-compose/version.desktop')))).toBe('5.6.0');
		expect(dockerComposeVersion.parse(output('v2.29.7\n'))).toBe('2.29.7');
		expect(dockerComposeVersion.parse(output('', 1))).toBeNull();
	});
});

describe('ipAddresses', () => {
	it('a container: loopback, the interface of docker and bridges', () => {
		expect(ipAddresses.parse(output(fixture('ip/addresses/container-with-docker')))?.map(({ name }) => name))
			.toEqual(['lo', 'eth0', 'docker0', 'br-0123456789ab', 'vethe139e20', 'veth40c35c7']);
	});

	it('a virtual machine with a public and a private address', () => {
		const interfaces = ipAddresses.parse(output(fixture('ip/addresses/kvm-public-ip'))) ?? [];

		expect(interfaces.find(({ name }) => name === 'eth0')).toEqual({
			name: 'eth0',
			ipv4: ['203.0.113.10'],
			ipv6: ['fe80::1'],
		});
		expect(interfaces.find(({ name }) => name === 'eth1')?.ipv4).toEqual(['192.168.1.11']);
	});

	it('a Raspberry Pi without IPv6', () => {
		expect(ipAddresses.parse(output(fixture('ip/addresses/raspberry-pi')))?.flatMap(({ ipv6 }) => ipv6)).toEqual([]);
	});

	it('a veth pair without its `@if`', () => {
		expect(ipAddresses.parse(output('7: veth1a2b3c@if6    inet6 fe80::1/64 scope link \\       valid_lft forever\n')))
			.toEqual([{ name: 'veth1a2b3c', ipv4: [], ipv6: ['fe80::1'] }]);
	});
});

describe('ipDefaultRoutes', () => {
	it('two default routes in their order', () => {
		expect(ipDefaultRoutes.parse(output(fixture('ip/default-routes/kvm-public-ip')))).toEqual([
			{ interface: 'eth0', gateway: '203.0.113.1' },
			{ interface: 'eth0', gateway: '203.0.113.1' },
		]);
	});

	it('through a private gateway, from a Raspberry Pi, from a container', () => {
		const routes = (name: string): unknown => ipDefaultRoutes.parse(output(fixture(`ip/default-routes/${name}`)));

		expect(routes('kvm-private-only')).toEqual([{ interface: 'eth1', gateway: '192.168.1.11' }]);
		expect(routes('raspberry-pi')).toEqual([{ interface: 'eth0', gateway: '192.168.1.1' }]);
		expect(routes('container')).toEqual([{ interface: 'eth0', gateway: '172.17.0.1' }]);
	});

	it('straight into an interface: no gateway', () => {
		expect(ipDefaultRoutes.parse(output('default dev wg0 scope link\n'))).toEqual([{ interface: 'wg0', gateway: null }]);
	});
});
