import type { ComposeChangeAction, ComposeContainer, ComposeResourceKind } from 'taskop-shell';

import type { ComposeChangeReason } from '../../shared/index.ts';

// the codes of the plan table take the reasons, so they are declared with the codes
export type { ComposeChangeReason } from '../../shared/index.ts';
export type { ComposeChangeAction, ComposeResourceKind } from 'taskop-shell';

// A container of the project next to what its image reference points to now
export interface ComposeContainerState extends Omit<ComposeContainer, 'imageId'> {
	// the image id the container runs
	readonly image: string;
	// the id its image reference points to now; empty — the image is gone
	readonly currentImage: string;
}

export interface ComposeState {
	// service → `config --hash`
	readonly serviceHashes: ReadonlyMap<string, string>;
	readonly containers: readonly ComposeContainerState[];
}

// What `docker compose up --dry-run` would do
export interface ComposePlannedChange {
	readonly kind: ComposeResourceKind;
	// a container or network name, an image reference
	readonly name: string;
	readonly action: ComposeChangeAction;
	// only for `recreate`; empty — neither differs (e.g. a dependency is recreated)
	readonly reasons: readonly ComposeChangeReason[];
	// a container: its compose service, e.g. for a restart of the services `up` hasn't just (re)started
	readonly service?: string;
}
