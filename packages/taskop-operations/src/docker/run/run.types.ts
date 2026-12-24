import type { CommandOptions } from 'taskop-core';

// A bind mount: `source` is a path on the machine with docker, named volumes are not supported.
export interface DockerVolume {
	readonly source: string;
	readonly target: string;
	readonly readOnly?: boolean;
}

export interface DockerRunContainer {
	readonly image: string;
	// without it — the CMD of the image
	readonly command?: readonly string[];
	readonly volumes?: readonly DockerVolume[];
	// `-e NAME=value`: visible in argv, so no secrets here
	readonly env?: Readonly<Record<string, string>>;
	// read from stdin inside the container: needs `sh` in the image
	readonly secretEnv?: Readonly<Record<string, string>>;
	// `-i`: the container reads stdin
	readonly interactive?: boolean;
}

export interface DockerRunOptions
	extends Omit<DockerRunContainer, 'interactive'>,
	Pick<CommandOptions, 'ignoreErrors' | 'input' | 'nothrow' | 'quiet' | 'readOnly' | 'secretStdout' | 'timeout'> {
	// in docker of the machine running `taskop`, not on the host of the task; relative volume sources are
	// relative to the directory of taskop.config.ts, like `localPath`
	readonly local?: boolean;
}
