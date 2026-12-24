/** `State.Status` of a container; `unknown` — a value of a newer Docker. */
export type ContainerStatus = 'created' | 'dead' | 'exited' | 'paused' | 'removing' | 'restarting' | 'running' | 'unknown';

/** `State.Health.Status`; `none` — the container has no healthcheck, `unknown` — a value of a newer Docker. */
export type ContainerHealth = 'healthy' | 'none' | 'starting' | 'unhealthy' | 'unknown';

/** The state of a container from `docker inspect`. */
export interface ContainerState {
	// without the leading `/`
	readonly name: string;
	readonly status: ContainerStatus;
	readonly health: ContainerHealth;
}

/** The daemon of docker from `docker info`. */
export interface DockerDaemon {
	readonly version: string;
	// `json-file`, `local`, `journald`
	readonly logDriver: string;
	// `overlay2`, `overlayfs`
	readonly storageDriver: string;
	readonly rootDir: string;
}

export type PublishedPortProtocol = 'sctp' | 'tcp' | 'udp';

/** A host port published by a running container. */
export interface PublishedPort {
	readonly container: string;
	// without brackets: `0.0.0.0`, `::`, `127.0.0.1`
	readonly address: string;
	readonly port: number;
	readonly proto: PublishedPortProtocol;
}

/** A bind mount: `source` is a path on the machine with docker, named volumes are not supported. */
export interface DockerVolume {
	readonly source: string;
	readonly target: string;
	readonly readOnly?: boolean;
}

export interface DockerRunArgs {
	readonly image: string;
	// without it — the CMD of the image
	readonly command?: readonly string[];
	readonly volumes?: readonly DockerVolume[];
	// `-e NAME=value`: visible in argv, so no secrets here
	readonly env?: Readonly<Record<string, string>>;
	// read from stdin inside the container before the command: needs `sh` in the image and a `command`
	readonly secretEnvNames?: readonly string[];
	// `-i`: the container reads stdin
	readonly interactive?: boolean;
}

/** A row of `docker ps`. */
export interface RunningContainer {
	readonly name: string;
	// human-readable: `Up 3 hours (healthy)`
	readonly status: string;
}
