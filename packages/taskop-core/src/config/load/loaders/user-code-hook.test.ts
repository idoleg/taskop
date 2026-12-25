import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import type { ResolveFnOutput, ResolveHookContext } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ConfigLoadError } from '../config-load-error.ts';

import { createUserCodeHook } from './user-code-hook.ts';
import type { UserCodeHook } from './user-code-hook.ts';

describe('user code hook', () => {
	let root: string;
	let hook: UserCodeHook;

	const at = (relativePath: string): string => path.join(root, relativePath);
	const urlOf = (relativePath: string): string => pathToFileURL(at(relativePath)).href;

	// like Node: relative specifiers against the parent, bare ones — the packages in node_modules
	const nextResolve = (specifier: string, context?: Partial<ResolveHookContext>): ResolveFnOutput => {
		if (specifier.startsWith('node:')) {
			return { url: specifier };
		}

		if (specifier.startsWith('.')) {
			return { url: new URL(specifier, context?.parentURL).href };
		}

		return { url: urlOf(`node_modules/${specifier}/index.js`) };
	};

	const resolve = (specifier: string, parentURL: string): string => (
		hook.resolve(specifier, { conditions: [], importAttributes: {}, parentURL }, nextResolve).url
	);

	beforeEach(() => {
		root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'taskop-user-code-')));
		['my-servers', 'other', 'node_modules/lib'].forEach((directory) => {
			mkdirSync(at(directory), { recursive: true });
			writeFileSync(at(`${directory}/package.json`), '{}');
		});
		hook = createUserCodeHook();
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it('records the files of the config\'s package at any depth and keeps their URLs', () => {
		const files = hook.start(at('my-servers/taskop.config.ts'));
		const hosts = resolve('./hosts.ts', urlOf('my-servers/taskop.config.ts'));

		expect(hosts).toBe(urlOf('my-servers/hosts.ts'));
		expect(resolve('./lib/health.ts', hosts)).toBe(urlOf('my-servers/lib/health.ts'));
		expect([...files]).toEqual([
			at('my-servers/taskop.config.ts'),
			at('my-servers/hosts.ts'),
			at('my-servers/lib/health.ts'),
		]);
	});

	it('records the modules the tasks import after the config is loaded', () => {
		const files = hook.start(at('my-servers/taskop.config.ts'));

		resolve('./tasks/late.ts', urlOf('my-servers/hosts.ts'));

		expect([...files]).toEqual([at('my-servers/taskop.config.ts'), at('my-servers/tasks/late.ts')]);
	});

	it('packages imported by name and built-in modules keep their URL and are not user code', () => {
		const files = hook.start(at('my-servers/taskop.config.ts'));
		const configUrl = urlOf('my-servers/taskop.config.ts');

		expect(resolve('lib', configUrl)).toBe(urlOf('node_modules/lib/index.js'));
		expect(resolve('node:fs', configUrl)).toBe('node:fs');
		expect([...files]).toEqual([at('my-servers/taskop.config.ts')]);
	});

	it('an import from a module outside the config\'s package is left as it is', () => {
		const files = hook.start(at('my-servers/taskop.config.ts'));

		expect(resolve('./index.ts', urlOf('other/main.ts'))).toBe(urlOf('other/index.ts'));
		expect(resolve('../my-servers/hosts.ts', urlOf('other/main.ts'))).toBe(urlOf('my-servers/hosts.ts'));
		expect(resolve('./helper.js', urlOf('node_modules/lib/index.js'))).toBe(urlOf('node_modules/lib/helper.js'));
		expect([...files]).toEqual([at('my-servers/taskop.config.ts')]);
	});

	it('nothing is recorded before a config is started', () => {
		expect(resolve('./hosts.ts', urlOf('my-servers/taskop.config.ts'))).toBe(urlOf('my-servers/hosts.ts'));
		expect([...hook.start(at('my-servers/taskop.config.ts'))]).toEqual([at('my-servers/taskop.config.ts')]);
	});

	it('a file of another package imported by path: a ConfigLoadError with the hint to import it by name', () => {
		hook.start(at('my-servers/taskop.config.ts'));

		const configUrl = urlOf('my-servers/taskop.config.ts');

		expect(() => resolve('../other/index.ts', configUrl)).toThrow(ConfigLoadError);
		expect(() => resolve('../other/index.ts', configUrl)).toThrow(expect.objectContaining({
			code: 'core.config.import-by-path',
			details: expect.objectContaining({ specifier: '../other/index.ts' }) as unknown,
		}));
	});
});
