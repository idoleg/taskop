import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// One thread is one `globalThis`, so it takes a real `node` process: vitest shares neither the loader nor the modules with it.
// The copy is of the sources, which Node runs as they are: the test doesn't depend on a build.
const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const toUrl = (filePath: string): string => pathToFileURL(filePath).href;
const coreIndex = toUrl(path.join(packageRoot, 'src/index.ts'));

const runNode = (code: string): unknown =>
	JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	})) as unknown;

const tryImport = (url: string): string => (
	`await import(${JSON.stringify(url)}).then(() => 'loaded', (error) => \`\${error.name}: \${JSON.stringify(error.details)}\`)`
);

// Each case starts a `node` process: under a parallel `pnpm check` that can take longer than vitest's 5 s.
const ProcessTestTimeoutMs = 30_000;

describe('one copy of the core in a thread', { timeout: ProcessTestTimeoutMs }, () => {
	let root: string;
	let copyIndex: string;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'taskop-core-copy-')));
		cpSync(path.join(packageRoot, 'src'), path.join(root, 'src'), { recursive: true });
		cpSync(path.join(packageRoot, 'package.json'), path.join(root, 'package.json'));
		symlinkSync(path.join(packageRoot, 'node_modules'), path.join(root, 'node_modules'));
		copyIndex = toUrl(path.join(root, 'src/index.ts'));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it('a second copy fails on load and names both', () => {
		const result = runNode([
			`const first = ${tryImport(coreIndex)};`,
			`const second = ${tryImport(copyIndex)};`,
			'console.log(JSON.stringify({ first, second }));',
		].join('\n'));

		expect(result).toEqual({
			first: 'loaded',
			second: expect.stringContaining('DuplicateCoreError: {"firstPath":') as string,
		});
		expect((result as { second: string }).second).toContain(path.join(packageRoot, 'src'));
		expect((result as { second: string }).second).toContain(path.join(root, 'src'));
	});

	it('the same copy imported again is fine, the client entry included', () => {
		const result = runNode([
			`const first = ${tryImport(coreIndex)};`,
			`const again = ${tryImport(coreIndex)};`,
			`const client = ${tryImport(toUrl(path.join(packageRoot, 'src/client.ts')))};`,
			`const testing = ${tryImport(toUrl(path.join(packageRoot, 'src/testing.ts')))};`,
			'console.log(JSON.stringify({ first, again, client, testing }));',
		].join('\n'));

		expect(result).toEqual({ first: 'loaded', again: 'loaded', client: 'loaded', testing: 'loaded' });
	});

	it('the client entry detects a second copy too', () => {
		const result = runNode([
			`await import(${JSON.stringify(coreIndex)});`,
			`console.log(JSON.stringify(${tryImport(toUrl(path.join(root, 'src/client.ts')))}));`,
		].join('\n'));

		expect(result).toEqual(expect.stringContaining('DuplicateCoreError'));
	});
});
