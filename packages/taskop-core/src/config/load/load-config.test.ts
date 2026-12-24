import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { defineConfig, defineHost } from '../define/index.ts';
import { ConfigValidationError } from '../validate/index.ts';

import { ConfigLoadError } from './config-load-error.ts';
import { findConfigFile } from './find-config-file.ts';
import { FileConfigLoaders, loadConfig } from './load-config.ts';
import type { ConfigLoader, FileConfigLoaderName, LoadedUserCode } from './loaders/index.ts';

const EmptyConfig = { hosts: [], modules: [] };

const fakeLoader = (name: FileConfigLoaderName, load: ConfigLoader['load']): ConfigLoader & { readonly calls: string[] } => {
	const calls: string[] = [];

	return {
		name,
		calls,
		load: async (filePath): Promise<LoadedUserCode> => {
			calls.push(filePath);

			return load(filePath);
		},
	};
};

const failingLoader = (name: FileConfigLoaderName, message: string): ConfigLoader => (
	fakeLoader(name, async () => Promise.reject(new Error(message)))
);

describe('loadConfig', () => {
	let root: string;

	beforeEach(() => {
		root = mkdtempSync(path.join(os.tmpdir(), 'taskop-config-'));
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	const write = (relativePath: string, content: string): string => {
		const filePath = path.join(root, relativePath);

		mkdirSync(path.dirname(filePath), { recursive: true });
		writeFileSync(filePath, content);

		return filePath;
	};

	describe('findConfigFile', () => {
		it('finds taskop.config.ts in the current directory or above', () => {
			const configPath = write('repo/infrastructure/taskop.config.ts', '');

			mkdirSync(path.join(root, 'repo/.git'));
			mkdirSync(path.join(root, 'repo/infrastructure/modules/base'), { recursive: true });

			expect(findConfigFile(path.join(root, 'repo/infrastructure'))).toBe(configPath);
			expect(findConfigFile(path.join(root, 'repo/infrastructure/modules/base'))).toBe(configPath);
		});

		it('stops at the root of the repository', () => {
			write('taskop.config.ts', '');
			mkdirSync(path.join(root, 'repo/.git'), { recursive: true });
			mkdirSync(path.join(root, 'repo/packages'), { recursive: true });

			expect(findConfigFile(path.join(root, 'repo/packages'))).toBeUndefined();
		});
	});

	describe('a file', () => {
		it('imports the default export of taskop.config.ts in the directory and validates it', async () => {
			const configPath = write('infrastructure/taskop.config.ts', [
				'const hostNames: string[] = [];',
				'export default { hosts: hostNames, modules: [], defaults: { logDirectory: \'logs\' } };',
			].join('\n'));

			const loaded = await loadConfig({ loader: 'node', directory: path.join(root, 'infrastructure') });

			expect(loaded).toMatchObject({ path: configPath, directory: path.join(root, 'infrastructure'), loader: 'node' });
			expect(loaded.config.defaults.logDirectory).toBe('logs');
		});

		it('a file name of its own', async () => {
			const configPath = write('custom/my.config.ts', 'export default { hosts: [], modules: [] };');

			expect((await loadConfig({ loader: 'node', directory: path.join(root, 'custom'), fileName: 'my.config.ts' })).path)
				.toBe(configPath);
		});

		it('only the loader of the source is used', async () => {
			const configPath = write('taskop.config.ts', '');
			const tsx = fakeLoader('tsx', async () => Promise.resolve({ value: EmptyConfig, files: new Set([configPath]) }));
			const node = fakeLoader('node', async () => Promise.resolve({ value: EmptyConfig }));

			const loaded = await loadConfig({ loader: 'tsx', directory: root }, { loaders: { node, tsx } });

			expect(loaded).toMatchObject({ path: configPath, loader: 'tsx', files: new Set([configPath]) });
			expect(tsx.calls).toEqual([configPath]);
			expect(node.calls).toEqual([]);
		});

		it('a file that is not found', async () => {
			await expect(loadConfig({ loader: 'node', directory: root, fileName: 'missing.ts' })).rejects.toMatchObject({
				code: 'core.config.not-found',
				details: { path: expect.stringMatching(/missing\.ts$/) },
			});
		});

		it('a config without `defineConfig` as the default export', async () => {
			write('taskop.config.ts', 'export const config = { hosts: [], modules: [] };');

			await expect(loadConfig({ loader: 'node', directory: root })).rejects.toMatchObject({ code: 'core.config.no-default-export' });
		});

		it('a config that fails to import: a ConfigLoadError with the cause', async () => {
			write('taskop.config.ts', '');

			const loaders = { ...FileConfigLoaders, tsx: failingLoader('tsx', 'no secret') };
			const error = await loadConfig({ loader: 'tsx', directory: root }, { loaders }).catch((caught: unknown) => caught);

			expect(error).toBeInstanceOf(ConfigLoadError);
			expect(error).toMatchObject({
				code: 'core.config.load-failed',
				details: { path: expect.stringMatching(/taskop\.config\.ts$/), loader: 'tsx', detail: 'no secret', suggestTsx: false },
			});
			expect((error as ConfigLoadError).cause).toMatchObject({ message: 'no secret' });
		});

		it('when Node can\'t load the config, the error suggests tsx', async () => {
			write('taskop.config.ts', '');

			const loaders = { ...FileConfigLoaders, node: failingLoader('node', 'Cannot find module ./hosts.js') };

			await expect(loadConfig({ loader: 'node', directory: root }, { loaders })).rejects
				.toMatchObject({ details: { loader: 'node', suggestTsx: true } });
		});

		it('validation errors are a ConfigValidationError', async () => {
			write('taskop.config.ts', 'export default { hosts: [], modules: [{ name: \'bad name\', tasks: [] }] };');

			await expect(loadConfig({ loader: 'node', directory: root })).rejects.toThrow(ConfigValidationError);
		});

		it('the load time is measured around the loader', async () => {
			write('taskop.config.ts', '');

			let time = 1000;
			const slow = fakeLoader('node', async () => {
				time += 312.4;

				return Promise.resolve({ value: EmptyConfig });
			});

			const loaders = { ...FileConfigLoaders, node: slow };
			const loaded = await loadConfig({ loader: 'node', directory: root }, { loaders, now: () => time });

			expect(loaded.durationMs).toBe(312);
		});
	});

	describe('a config in memory', () => {
		const config = defineConfig({ hosts: [defineHost({ name: 'web1', connection: { host: '10.0.0.1' } })], modules: [] });

		it('is validated, nothing is imported; its path is the directory', async () => {
			const loaded = await loadConfig({ loader: 'memory', config, directory: root });

			expect(loaded).toMatchObject({ path: root, directory: root, loader: 'memory', durationMs: 0 });
			expect(loaded.config.hosts.map((host) => host.name)).toEqual(['web1']);
		});

		it('the directory is the current one by default', async () => {
			expect((await loadConfig({ loader: 'memory', config })).directory).toBe(process.cwd());
		});

		it('validation errors are a ConfigValidationError', async () => {
			const invalid = defineConfig({ hosts: [], modules: [], defaults: { slowThresholdMs: -1 } });

			await expect(loadConfig({ loader: 'memory', config: invalid })).rejects.toThrow(ConfigValidationError);
		});
	});
});
