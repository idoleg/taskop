import type { Selection } from 'taskop-core/client';

import type { SelectionOptions } from '../cli.types.ts';

/** Turns the selectors and flags of a command into a Selection. */
export const toSelection = (selectors: readonly string[], options: SelectionOptions): Selection => ({
	selectors: [...selectors],
	hosts: options.hosts,
	tags: options.tags,
	skipTags: options.skipTags,
	startAt: options.startAt,
	withDeps: options.withDeps,
});
