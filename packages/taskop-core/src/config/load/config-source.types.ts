import type { Config } from '../define/index.ts';

import type { FileConfigLoaderName } from './loaders/index.ts';

// The config file and the loader that imports it. Relative paths of the run (`.taskop/cm`, `defaults.logDirectory`,
// `localPath`) resolve against `directory`.
export interface FileConfigSource {
	readonly loader: FileConfigLoaderName;
	readonly directory: string;
	// `taskop.config.ts` by default
	readonly fileName?: string;
}

// A config object: nothing is imported, so it works only in the thread that holds it.
export interface MemoryConfigSource {
	readonly loader: 'memory';
	readonly config: Config;
	// the current directory by default
	readonly directory?: string;
}

export type ConfigSource = FileConfigSource | MemoryConfigSource;
