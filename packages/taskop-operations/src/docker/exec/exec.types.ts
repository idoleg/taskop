import type { CommandOptions } from 'taskop-core';

import type { ComposeProject } from '../docker.types.ts';

// `docker compose exec -T` in the running container of a service
export interface ComposeExecContainer extends ComposeProject {
	readonly service: string;
	readonly command: readonly string[];
	readonly user?: string;
	// `-e NAME=value`: visible in argv, so no secrets here
	readonly env?: Readonly<Record<string, string>>;
	// read from stdin inside the container: needs `sh` in the image
	readonly secretEnv?: Readonly<Record<string, string>>;
}

export type ComposeExecOptions = ComposeExecContainer
	& Pick<CommandOptions, 'ignoreErrors' | 'input' | 'nothrow' | 'quiet' | 'readOnly' | 'secretStdout' | 'timeout'>;
