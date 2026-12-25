import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { FileConfigLoaderName } from './loaders/index.ts';

// vitest loads modules through Vite, which resolves and transforms them itself: what Node does is seen only in a separate
// `node` process. It runs the package sources; with the `taskop-source` condition `taskop-core` of the fixture is the same
// `src/index.ts`. The rules of the hook are in user-code-hook.test.ts.
const packageRoot = fileURLToPath(new URL('../../..', import.meta.url));
const sourceIndex = pathToFileURL(path.join(packageRoot, 'src/index.ts')).href;

const runNode = (code: string): unknown =>
	JSON.parse(execFileSync(process.execPath, ['--conditions=taskop-source', '--input-type=module', '-e', code], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	})) as unknown;

// Each case starts `node` (and tsx) processes: under a parallel `pnpm check` that can take longer than vitest's 5 s.
const ProcessTestTimeoutMs = 30_000;

describe('loadConfig in Node', { timeout: ProcessTestTimeoutMs }, () => {
	let root: string;
	let projectDirectory: string;

	const write = (relativePath: string, content: string): string => {
		const filePath = path.join(root, relativePath);

		mkdirSync(path.dirname(filePath), { recursive: true });
		writeFileSync(filePath, content);

		return filePath;
	};

	beforeAll(() => {
		// like the workspace: packages are symlinks in node_modules, the config's package has its own package.json
		root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'taskop-node-config-')));
		projectDirectory = path.join(root, 'my-servers');
		mkdirSync(path.join(root, 'node_modules'), { recursive: true });
		symlinkSync(packageRoot, path.join(root, 'node_modules/taskop-core'));
		write('node_modules/fake-lib/package.json', JSON.stringify({ name: 'fake-lib', type: 'module', exports: './index.js' }));
		write('node_modules/fake-lib/index.js', 'export const instance = {};\n');
		write('my-servers/package.json', JSON.stringify({ name: 'my-servers', type: 'module' }));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	const loadInNode = (configName: string, loader: FileConfigLoaderName = 'node'): unknown => runNode([
		`const { loadConfig } = await import(${JSON.stringify(sourceIndex)});`,
		`const source = { loader: '${loader}', directory: ${JSON.stringify(projectDirectory)}, fileName: '${configName}' };`,
		'const loaded = await loadConfig(source).catch((error) => ({ error: { code: error.code, details: error.details } }));',
		'console.log(JSON.stringify(loaded.error === undefined',
		'	? { loader: loaded.loader, files: [...loaded.files ?? []].sort() }',
		'	: { error: loaded.error }));',
	].join('\n'));

	it('a config with `.ts` imports: loaded by Node, without tsx', () => {
		write('my-servers/hosts.ts', 'export const hosts: string[] = [];\n');
		write('my-servers/ts.config.ts', [
			'import { hosts } from \'./hosts.ts\';',
			'export default { hosts, modules: [] };',
		].join('\n'));

		expect(loadInNode('ts.config.ts')).toEqual({
			loader: 'node',
			files: [path.join(projectDirectory, 'hosts.ts'), path.join(projectDirectory, 'ts.config.ts')],
		});
	});

	it('a config with `.js` imports: Node can\'t and suggests tsx, tsx loads it', () => {
		write('my-servers/js-hosts.ts', 'export const hosts: string[] = [];\n');
		write('my-servers/js.config.ts', [
			'import { hosts } from \'./js-hosts.js\';',
			'export default { hosts, modules: [] };',
		].join('\n'));

		expect(loadInNode('js.config.ts'))
			.toMatchObject({ error: { code: 'core.config.load-failed', details: { loader: 'node', suggestTsx: true } } });
		expect(loadInNode('js.config.ts', 'tsx')).toMatchObject({ loader: 'tsx' });
	});

	it('a breakpoint set by the file\'s URL, as a debugger does, binds to the user code', () => {
		const taskPath = write('my-servers/debug-task.ts', 'export const task = (): number => {\n\treturn 1;\n};\n');

		write('my-servers/debug.config.ts', [
			'import { task } from \'./debug-task.ts\';',
			'export default { hosts: [], modules: [], task };',
		].join('\n'));

		const result = runNode([
			'import { Session } from \'node:inspector/promises\';',
			`const { loadConfig } = await import(${JSON.stringify(sourceIndex)});`,
			'const session = new Session();',
			'session.connect();',
			'const resolved = [];',
			'session.on(\'Debugger.breakpointResolved\', ({ params }) => resolved.push(params.location.lineNumber));',
			'await session.post(\'Debugger.enable\');',
			`await session.post('Debugger.setBreakpointByUrl', { url: ${JSON.stringify(pathToFileURL(taskPath).href)}, lineNumber: 1 });`,
			`await loadConfig({ loader: 'node', directory: ${JSON.stringify(projectDirectory)}, fileName: 'debug.config.ts' });`,
			'session.disconnect();',
			'console.log(JSON.stringify({ resolved }));',
		].join('\n'));

		expect(result).toEqual({ resolved: [1] });
	});

	it.each<FileConfigLoaderName>(['node', 'tsx'])('%s keeps one copy of the core: the config imports it by name', (loader) => {
		write('my-servers/core.config.ts', [
			'import { allHosts } from \'taskop-core\';',
			'import { instance } from \'fake-lib\';',
			'export default { hosts: [], modules: [], allHosts, instance };',
		].join('\n'));

		// packages imported by name are not user code: only the config is in `files`
		expect(loadInNode('core.config.ts', loader)).toEqual({ loader, files: [path.join(projectDirectory, 'core.config.ts')] });
	});
});
