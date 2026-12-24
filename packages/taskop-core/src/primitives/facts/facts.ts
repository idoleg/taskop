import {
	dockerComposeVersion,
	dockerInfo,
	dpkgArchitecture,
	findmnt,
	invokingUser,
	ipAddresses,
	ipDefaultRoutes,
	nproc,
	osRelease,
	procDeviceTreeModel,
	procMeminfo,
	systemdDetectVirt,
	timedatectlShow,
	uname,
} from 'taskop-shell';

import { assertHostContext } from '../../context/index.ts';

import type { HostContext, HostServices } from '../../context/index.ts';
import { definePrimitiveFunction } from '../define-primitive.ts';
import { invoke } from '../invoke/index.ts';

import type { HostFacts } from './facts.types.ts';

const FactsKey = Symbol('facts');

const PrivateIpv4Patterns = [
	/^10\.\d+\.\d+\.\d+$/,
	/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/,
	/^192\.168\.\d+\.\d+$/,
];

const isPrivateIpv4 = (address: string): boolean => PrivateIpv4Patterns.some((pattern) => pattern.test(address));

// Every command on its own, all at once: the transport keeps the number of parallel channels of the connection
// within its limit, so the facts take a few round trips instead of one per command.
const gatherFacts = async (ctx: HostContext): Promise<HostFacts> => {
	const options = { quiet: true };
	const [os, kernel, dpkgArch, user, cpus, memory, virtualization, model, time, root, docker, composeVersion, interfaces, routes]
		= await Promise.all([
			invoke(ctx, osRelease, undefined, options),
			invoke(ctx, uname, undefined, options),
			invoke(ctx, dpkgArchitecture, undefined, options),
			invoke(ctx, invokingUser, undefined, options),
			invoke(ctx, nproc, undefined, options),
			invoke(ctx, procMeminfo, undefined, options),
			invoke(ctx, systemdDetectVirt, undefined, options),
			invoke(ctx, procDeviceTreeModel, undefined, options),
			invoke(ctx, timedatectlShow, undefined, options),
			invoke(ctx, findmnt, '/', options),
			invoke(ctx, dockerInfo, undefined, options),
			invoke(ctx, dockerComposeVersion, undefined, options),
			invoke(ctx, ipAddresses, undefined, options),
			invoke(ctx, ipDefaultRoutes, undefined, options),
		]);
	const networkInterfaces = interfaces ?? [];

	return {
		os: {
			id: os?.id ?? '',
			versionId: os?.versionId ?? '',
			versionCodename: os?.versionCodename ?? '',
		},
		// the name of dpkg is the one of apt repositories; the name of the kernel only without dpkg
		arch: dpkgArch ?? kernel.machine,
		hostname: kernel.nodename,
		kernel: kernel.kernelRelease,
		user: user === null ? null : { name: user.name, home: user.home, uid: user.uid },
		cpus,
		memory: { totalBytes: memory.totalBytes, swapBytes: memory.swapTotalBytes },
		virtualization,
		model,
		network: { interfaces: networkInterfaces, defaultRoute: routes?.[0] ?? null },
		privateIps: networkInterfaces.flatMap(({ ipv4 }) => ipv4.filter(isPrivateIpv4)),
		timezone: time === null || time.timezone === '' ? null : time.timezone,
		rootFs: root === null ? null : { source: root.source, fsType: root.fsType },
		docker: docker === null ? null : { ...docker, composeVersion },
	};
};

// Gathered on the host (a `$(dpkg --print-architecture)` in a local script would run on the client) on first use, then cached.
// The cache is the host memo, not per `ctx`: the next task gets the same facts; a failed gathering is retried.
export const facts = definePrimitiveFunction(async (ctx: HostContext, services: HostServices): Promise<HostFacts> => {
	assertHostContext(ctx, 'facts');

	return services.hostMemo.getOrSet(FactsKey, async () => gatherFacts(ctx));
});
