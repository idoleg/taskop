import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// The entries are checked as a consumer gets them: Node resolves `taskop/…` by `exports` of package.json to the built
// `dist/` (a package may import itself by its name), which vitest's own resolution would not show.
const packageRoot = fileURLToPath(new URL('..', import.meta.url));

const importInNode = (specifier: string): unknown =>
	JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', [
		`const loaded = await import(${JSON.stringify(specifier)})`,
		'	.then((entry) => ({ names: Object.keys(entry).sort() }), (error) => ({ error: error.code }));',
		'console.log(JSON.stringify(loaded));',
	].join('\n')], {
		cwd: packageRoot,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	})) as unknown;

const ProcessTestTimeoutMs = 30_000;

describe('the entries of the published package', { timeout: ProcessTestTimeoutMs }, () => {
	it('taskop/reporters gives the reporters and defineReporter', () => {
		expect(importInNode('taskop/reporters')).toEqual({
			names: ['ConsoleReporterRunError', 'createConsoleReporter', 'createLogFileReporter', 'defineReporter'],
		});
	});

	it('taskop/messages gives the catalogs and the render functions', () => {
		expect(importInNode('taskop/messages')).toEqual({
			names: ['CliMessages', 'CoreMessages', 'OperationsMessages', 'ShellMessages', 'renderError', 'renderText'],
		});
	});

	it.each(['taskop', 'taskop/dist/cli/main.js', 'taskop/dist/reporters/index.js', 'taskop/src/messages.ts'])(
		'%s is not exported',
		(specifier) => {
			expect(importInNode(specifier)).toEqual({ error: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
		},
	);
});
