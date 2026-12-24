import { existsSync } from 'node:fs';
import path from 'node:path';

import { errorText } from 'taskop-shell/errors';

import type { ValidatedConfig } from '../config.types.ts';
import type { Config } from '../define/index.ts';
import { validateConfig } from '../validate/index.ts';

import { ConfigLoadError } from './config-load-error.ts';
import type { ConfigSource, FileConfigSource, MemoryConfigSource } from './config-source.types.ts';
import { ConfigFileName } from './find-config-file.ts';
import { nodeLoader, tsxLoader } from './loaders/index.ts';
import type { ConfigLoader, ConfigLoaderName, FileConfigLoaderName, LoadedUserCode } from './loaders/index.ts';

export const FileConfigLoaders: Readonly<Record<FileConfigLoaderName, ConfigLoader>> = { node: nodeLoader, tsx: tsxLoader };

export interface LoadConfigOptions {
	// tests replace the loaders of files
	readonly loaders?: Readonly<Record<FileConfigLoaderName, ConfigLoader>>;
	// monotonic milliseconds for the load time
	readonly now?: () => number;
}

// How the config was loaded: printed by the CLI and written to the run log.
export interface ConfigLoadInfo {
	// the config file; the directory of a config in memory
	readonly path: string;
	readonly loader: ConfigLoaderName;
	readonly durationMs: number;
}

export interface LoadedConfig extends ConfigLoadInfo {
	readonly config: ValidatedConfig;
	// relative paths of the run (`defaults.logDirectory`, `.taskop/cm`) resolve against it
	readonly directory: string;
	// the user code loaded with the config, when the loader tracks it (see `LoadedUserCode`)
	readonly files?: ReadonlySet<string>;
}

export const toConfigLoadInfo = ({ path: filePath, loader, durationMs }: ConfigLoadInfo): ConfigLoadInfo => (
	{ path: filePath, loader, durationMs }
);

//// Steps

interface ConfigLocation {
	readonly directory: string;
	readonly filePath: string;
}

const resolveConfigPath = (source: FileConfigSource): ConfigLocation => {
	const directory = path.resolve(source.directory);
	const filePath = path.join(directory, source.fileName ?? ConfigFileName);

	if (!existsSync(filePath)) {
		throw new ConfigLoadError('core.config.not-found', { path: filePath });
	}

	return { directory, filePath };
};

// The original error goes as `cause` and its text as `detail`: it is a message of Node or of the user code.
const importConfig = async (filePath: string, loader: ConfigLoader): Promise<LoadedUserCode> => {
	try {
		return await loader.load(filePath);
	} catch (error) {
		const details = { path: filePath, loader: loader.name, detail: errorText(error), suggestTsx: loader.name === 'node' };

		throw new ConfigLoadError('core.config.load-failed', details, { cause: error });
	}
};

const isConfig = (value: unknown): value is Config => (
	typeof value === 'object'
	&& value !== null
	&& Array.isArray((value as Partial<Config>).hosts)
	&& Array.isArray((value as Partial<Config>).modules)
);

const assertConfigShape = (value: unknown, filePath: string): Config => {
	if (!isConfig(value)) {
		throw new ConfigLoadError('core.config.no-default-export', { path: filePath });
	}

	return value;
};

//// Sources

const loadFile = async (source: FileConfigSource, options: LoadConfigOptions): Promise<LoadedConfig> => {
	const { loaders = FileConfigLoaders, now = (): number => performance.now() } = options;
	const { directory, filePath } = resolveConfigPath(source);

	const startedAt = now();
	const { value, files } = await importConfig(filePath, loaders[source.loader]);
	const durationMs = Math.round(now() - startedAt);

	const config = validateConfig(assertConfigShape(value, filePath));

	return {
		config,
		path: filePath,
		directory,
		loader: source.loader,
		durationMs,
		files,
	};
};

const loadMemory = (source: MemoryConfigSource): LoadedConfig => {
	const directory = path.resolve(source.directory ?? '.');

	return {
		config: validateConfig(source.config),
		path: directory,
		directory,
		loader: 'memory',
		durationMs: 0,
		files: undefined,
	};
};

// Loads the config with the loader of the source and validates it; validation errors are a `ConfigValidationError`.
export const loadConfig = async (source: ConfigSource, options: LoadConfigOptions = {}): Promise<LoadedConfig> => {
	if (source.loader === 'memory') {
		return loadMemory(source);
	}

	return loadFile(source, options);
};
