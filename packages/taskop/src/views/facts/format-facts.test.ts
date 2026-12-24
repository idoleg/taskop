import type { HostFacts } from 'taskop-core/client';
import { describe, expect, it } from 'vitest';

import { createConsoleTheme } from '../../format/index.ts';

import { formatFacts } from './format-facts.ts';

const PlainView = { theme: createConsoleTheme({ colors: false, slowThresholdMs: 10_000 }) };

const EdgeFacts: HostFacts = {
	os: { id: 'debian', versionId: '12', versionCodename: 'bookworm' },
	arch: 'arm64',
	hostname: 'edge',
	kernel: '6.6.51+rpt-rpi-2712',
	user: { name: 'deploy', home: '/home/deploy', uid: 1000 },
	cpus: 4,
	memory: { totalBytes: 8 * 1024 ** 3, swapBytes: 512 * 1024 ** 2 },
	virtualization: 'none',
	model: 'Raspberry Pi 5 Model B Rev 1.0',
	network: {
		interfaces: [
			{ name: 'lo', ipv4: ['127.0.0.1'], ipv6: ['::1'] },
			{ name: 'eth0', ipv4: ['192.168.1.10'], ipv6: ['2001:db8::46', 'fe80::1'] },
			{ name: 'wg0', ipv4: ['10.8.0.2', '10.9.0.2'], ipv6: [] },
			{ name: 'veth1a2b3c', ipv4: [], ipv6: ['fe80::2'] },
		],
		defaultRoute: { interface: 'eth0', gateway: '192.168.1.1' },
	},
	privateIps: ['192.168.1.10', '10.8.0.2', '10.9.0.2'],
	timezone: 'Europe/Berlin',
	rootFs: { source: '/dev/mmcblk0p2', fsType: 'ext4' },
	docker: { version: '28.3.0', composeVersion: '2.39.1', logDriver: 'journald', storageDriver: 'overlay2', rootDir: '/var/lib/docker' },
};

// a VPS without docker: no device-tree, the tools that were missing are unknown
const BareFacts: HostFacts = {
	...EdgeFacts,
	hostname: 'web3',
	user: null,
	cpus: null,
	memory: { totalBytes: 2 * 1024 ** 3, swapBytes: 0 },
	virtualization: 'kvm',
	model: null,
	network: { interfaces: [], defaultRoute: { interface: 'wg0', gateway: null } },
	timezone: null,
	rootFs: null,
	docker: null,
};

describe('formatFacts', () => {
	it('groups the facts of a host; the interfaces are a table aligned by columns', () => {
		expect(formatFacts({ hosts: [{ hostName: 'edge', value: EdgeFacts }], planErrors: [], aborted: false }, PlainView)).toEqual([
			'facts edge:',
			'  system',
			'    OS            debian 12 (bookworm)',
			'    kernel        6.6.51+rpt-rpi-2712',
			'    hostname      edge',
			'    timezone      Europe/Berlin',
			'    user          deploy (uid 1000, /home/deploy)',
			'  hardware',
			'    model         Raspberry Pi 5 Model B Rev 1.0',
			'    architecture  arm64',
			'    CPU           4',
			'    memory        8.0 GB, swap 512.0 MB',
			'    root FS       /dev/mmcblk0p2 (ext4)',
			'  network',
			'    interface  IPv4                IPv6',
			'    lo         127.0.0.1           ::1',
			'    eth0       192.168.1.10        2001:db8::46',
			'    wg0        10.8.0.2, 10.9.0.2',
			'    route         default via 192.168.1.1 (eth0)',
			'  docker',
			'    version       28.3.0, compose 2.39.1',
			'    drivers       logs journald, storage overlay2',
			'    directory     /var/lib/docker',
		]);
	});

	it('a host without docker, device-tree and interfaces; a failed host keeps its error', () => {
		const collected = {
			hosts: [{ hostName: 'web3', value: BareFacts }, { hostName: 'web4', error: 'Connection refused' }],
			planErrors: [],
			aborted: false,
		};

		expect(formatFacts(collected, PlainView)).toEqual([
			'facts web3:',
			'  system',
			'    OS              debian 12 (bookworm)',
			'    kernel          6.6.51+rpt-rpi-2712',
			'    hostname        web3',
			'    timezone        unknown',
			'    user            unknown',
			'  hardware',
			'    virtualization  kvm',
			'    architecture    arm64',
			'    CPU             unknown',
			'    memory          2.0 GB, swap none',
			'    root FS         unknown',
			'  network',
			'    interfaces      none',
			'    route           default on wg0',
			'  docker',
			'    docker          none',
			'',
			'facts web4:',
			'  ✗ Connection refused',
		]);
	});

	it('the header of a host has the color of the host, like the lines of a run', () => {
		const theme = createConsoleTheme({ colors: true, slowThresholdMs: 10_000 });
		const [header] = formatFacts({ hosts: [{ hostName: 'edge', error: 'unreachable' }], planErrors: [], aborted: false }, { theme });

		expect(header).toContain(theme.hostName('edge'));
	});
});
