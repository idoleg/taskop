import type { ComposeProject } from '../docker.types.ts';

export interface ComposeRestartOptions extends ComposeProject {
	readonly services: readonly string[];
}
