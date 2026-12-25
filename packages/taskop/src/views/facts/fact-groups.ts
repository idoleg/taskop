import { formatBytes } from 'taskop-core/client';
import type { HostFacts } from 'taskop-core/client';

import { formatTable } from '../../format/index.ts';
import { cliText } from '../../messages/index.ts';

import type { FactField } from '../../messages/index.ts';

import type { FactGroup, FactRow } from './facts.types.ts';

const field = (name: FactField): string => cliText('cli.facts.field', { field: name });

const unknown = (): string => cliText('cli.facts.unknown');

const describeOs = ({ os }: HostFacts): string => `${os.id} ${os.versionId}${os.versionCodename ? ` (${os.versionCodename})` : ''}`;

const describeUser = ({ user }: HostFacts): string => (user ? `${user.name} (uid ${user.uid}, ${user.home})` : unknown());

const describeMemory = ({ memory }: HostFacts): string => {
	if (!memory) {
		return unknown();
	}

	const swap = memory.swapBytes > 0 ? formatBytes(memory.swapBytes) : undefined;

	return cliText('cli.facts.memory', { total: formatBytes(memory.totalBytes), swap });
};

const describeRoute = ({ network: { defaultRoute } }: HostFacts): string => {
	if (defaultRoute === null) {
		return cliText('cli.facts.route');
	}

	return cliText('cli.facts.route', { interfaceName: defaultRoute.interface, gateway: defaultRoute.gateway ?? undefined });
};

const describeDocker = ({
	version,
	composeVersion,
	logDriver,
	storageDriver,
	rootDir,
}: NonNullable<HostFacts['docker']>): FactRow[] => [
	[field('version'), cliText('cli.facts.docker-version', { version, composeVersion: composeVersion ?? undefined })],
	[field('drivers'), cliText('cli.facts.docker-drivers', { logDriver, storageDriver })],
	[field('directory'), rootDir],
];

// fe80::/10 is on every interface, veth pairs of docker included: it says nothing about the host
const isLinkLocalIpv6 = (address: string): boolean => /^fe[89ab]/i.test(address);

const formatInterfaces = ({ network }: HostFacts): string[] => {
	const rows = network.interfaces
		.map(({ name, ipv4, ipv6 }) => ({
			name,
			ipv4: ipv4.join(', '),
			ipv6: ipv6.filter((address) => !isLinkLocalIpv6(address)).join(', '),
		}))
		.filter(({ ipv4, ipv6 }) => ipv4 !== '' || ipv6 !== '');
	const { header, rows: lines } = formatTable({
		columns: [{ key: 'name', label: field('interface') }, { key: 'ipv4', label: 'IPv4' }, { key: 'ipv6', label: 'IPv6' }],
		rows,
	});

	return rows.length > 0 ? [...header, ...lines] : [];
};

/** Groups a host's facts the way `taskop facts` shows them. */
export const factGroups = (hostFacts: HostFacts): FactGroup[] => {
	const {
		model,
		virtualization,
		cpus,
		rootFs,
		docker,
	} = hostFacts;
	const none = cliText('cli.facts.none');
	const interfaces = formatInterfaces(hostFacts);
	const noInterfacesRows: FactRow[] = interfaces.length > 0 ? [] : [[field('interfaces'), none]];
	const dockerRows: FactRow[] = docker ? describeDocker(docker) : [[field('docker'), none]];

	return [
		{
			title: cliText('cli.facts.group', { group: 'system' }),
			rows: [
				[field('os'), describeOs(hostFacts)],
				[field('kernel'), hostFacts.kernel || unknown()],
				[field('hostname'), hostFacts.hostname],
				[field('timezone'), hostFacts.timezone ?? unknown()],
				[field('user'), describeUser(hostFacts)],
			],
		},
		{
			title: cliText('cli.facts.group', { group: 'hardware' }),
			rows: [
				model === null ? [field('virtualization'), virtualization ?? unknown()] : [field('model'), model],
				[field('arch'), hostFacts.arch],
				[field('cpu'), cpus === null ? unknown() : String(cpus)],
				[field('memory'), describeMemory(hostFacts)],
				[field('root-fs'), rootFs ? `${rootFs.source} (${rootFs.fsType})` : unknown()],
			],
		},
		{
			title: cliText('cli.facts.group', { group: 'network' }),
			lines: interfaces,
			rows: [...noInterfacesRows, [field('route'), describeRoute(hostFacts)]],
		},
		{
			title: cliText('cli.facts.group', { group: 'docker' }),
			rows: dockerRows,
		},
	];
};
