export interface HostUser {
	readonly name: string;
	readonly home: string;
	readonly uid: number;
}

export interface HostMemory {
	readonly totalBytes: number;
	readonly swapBytes: number;
}

export interface NetworkInterface {
	// without the `@if5` of a veth pair
	readonly name: string;
	// addresses without the prefix length, as `ip -o addr` lists them, link-local ones included
	readonly ipv4: readonly string[];
	readonly ipv6: readonly string[];
}

export interface DefaultRoute {
	readonly interface: string;
	// `null` for a route straight into an interface (`default dev wg0`)
	readonly gateway: string | null;
}

export interface HostNetwork {
	// only the interfaces with an address
	readonly interfaces: readonly NetworkInterface[];
	readonly defaultRoute: DefaultRoute | null;
}

export interface RootFilesystem {
	readonly source: string;
	readonly fsType: string;
}

export interface DockerFacts {
	readonly version: string;
	readonly composeVersion: string | null;
	readonly logDriver: string;
	readonly storageDriver: string;
	readonly rootDir: string;
}

// A tool missing on the host gives `null` (or an empty list), not an error.
export interface HostFacts {
	readonly os: {
		readonly id: string;
		readonly versionId: string;
		// `bookworm`, `noble`: the suite of third-party apt repositories
		readonly versionCodename: string;
	};
	readonly arch: string;
	readonly hostname: string;
	readonly kernel: string;
	// the user of the connection: with `become` the one in `SUDO_USER`, not root
	readonly user: HostUser | null;
	readonly cpus: number | null;
	readonly memory: HostMemory | null;
	// `systemd-detect-virt`: `kvm`, `none`, …
	readonly virtualization: string | null;
	// `/proc/device-tree/model`: `Raspberry Pi 5 Model B Rev 1.0`; `null` on a VPS
	readonly model: string | null;
	readonly network: HostNetwork;
	// IPv4 of the private ranges, from `network.interfaces`
	readonly privateIps: readonly string[];
	readonly timezone: string | null;
	readonly rootFs: RootFilesystem | null;
	// `null` without docker or without access to its daemon
	readonly docker: DockerFacts | null;
}
