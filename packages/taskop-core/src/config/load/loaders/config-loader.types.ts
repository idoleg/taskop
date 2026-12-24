import type { FileConfigLoaderName } from '../../../shared/index.ts';

// in `shared`: the details of `core.config.load-failed` name the loader too
export type { ConfigLoaderName, FileConfigLoaderName } from '../../../shared/index.ts';

export interface LoadedUserCode {
	// the default export of the config file
	readonly value: unknown;
	// files of the config's package this load imported — the config, hosts, tasks, and those the tasks import later;
	// for watching them and reloading in a new worker. `node` and `tsx` track them, a loader may leave them out
	readonly files?: ReadonlySet<string>;
}

// How `taskop.config.ts` is imported; the loader is chosen explicitly by `ConfigSource.loader`.
// A loader stays in effect for the whole process: tasks import modules after the config is loaded too.
// It must not create a second copy of the core: a loader with a module graph of its own keeps `taskop-core`
// external, otherwise the second copy fails on load (`core-copy.ts`).
export interface ConfigLoader {
	readonly name: FileConfigLoaderName;
	// throws when this loader can't load the file
	readonly load: (filePath: string) => Promise<LoadedUserCode>;
}
