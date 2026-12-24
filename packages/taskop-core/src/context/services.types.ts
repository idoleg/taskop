import type { EventScope } from '../services/index.ts';

import type { AbandonedWork } from './abandoned-work.ts';
import type { HostResources, RunResources } from './create-services.ts';

// Internal state the runner binds to a context; only primitives see it. The run resources without
// the bus: events go through a scope with the location of the context.
export type RunServices = Pick<RunResources, 'clock' | 'interaction' | 'localTransport' | 'masker' | 'rootDirectory' | 'runMemo'> & {
	readonly events: EventScope;
	// what the facade's `unhandledRejection` listener reports work abandoned by a context of this run to
	readonly abandonedWork: AbandonedWork;
};

export type HostServices = RunServices & HostResources;
