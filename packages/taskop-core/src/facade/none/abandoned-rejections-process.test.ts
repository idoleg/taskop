import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Two sessions on the real `process`, each with the default target, in a child process: an unhandled rejection in
// a test worker would fail the test run. Plain JS: node strips the types of the imported `.ts` itself.
const ChildScript = [
	'import { setTimeout as sleep } from \'node:timers/promises\';',
	'const { srcUrl, directory, task } = JSON.parse(process.env.TASKOP_REJECTIONS_TEST);',
	'const { defineConfig, defineHost, defineModule, defineTask, remote } = await import(new URL(\'index.ts\', srcUrl));',
	'const { createTaskop, nonInteractive } = await import(new URL(\'client.ts\', srcUrl));',
	'const { createFakeRuntime, createFakeTransport, FakeClockTimestamp } = await import(new URL(\'testing.ts\', srcUrl));',
	'const web1 = defineHost({ name: \'web1\', connection: { host: \'10.0.0.1\', user: \'deploy\' } });',
	'const tasks = [',
	'	defineTask({ name: \'forget-failing\', run: async (ctx) => { void remote(ctx)`broken`; await sleep(100); } }),',
	'	defineTask({ name: \'abandon-wait\', run: async (ctx) => { void sleep(3_600_000, undefined, { signal: ctx.signal }); } }),',
	'];',
	'const config = defineConfig({ hosts: [web1], modules: [defineModule({ name: \'app\', hosts: web1, tasks })] });',
	'const open = async () => createTaskop({',
	'	source: { loader: \'memory\', config, directory },',
	'	runtime: createFakeRuntime({ remote: () => createFakeTransport().on(\'broken\', { exitCode: 3 }) }),',
	'	clock: { kind: \'fixed\', timestamp: FakeClockTimestamp },',
	'});',
	'const first = await open();',
	'const second = await open();',
	'await (await second.run({ selectors: [\'app:abandon-wait\'] }, { interaction: nonInteractive() })).getResult();',
	'const warnings = [];',
	'const run = await first.run({ selectors: [task] }, { interaction: nonInteractive() });',
	'run.subscribe((event) => { if (event.type === \'log\' && event.level === \'warn\') { warnings.push(event.taskId); } });',
	'await run.getResult();',
	'const listeners = [process.listenerCount(\'unhandledRejection\')];',
	'await first.close();',
	'listeners.push(process.listenerCount(\'unhandledRejection\'));',
	'await second.close();',
	'listeners.push(process.listenerCount(\'unhandledRejection\'));',
	'console.log(JSON.stringify({ warnings, listeners }));',
].join('\n');

// a child that never ends is killed after this
const ChildTimeoutMs = 20_000;
// A case starts a `node` process: under a parallel `pnpm check` that can take longer than vitest's 5 s; above the
// child's timeout so that a hung child is reported by its exit, not by vitest.
const ProcessTestTimeoutMs = 30_000;

interface ProcessResult {
	readonly exitCode: number | null;
	readonly stdout: string;
	readonly stderr: string;
}

describe('unhandled rejections with two sessions on process (isolation: none)', { timeout: ProcessTestTimeoutMs }, () => {
	let directory: string;

	beforeEach(() => {
		directory = mkdtempSync(path.join(tmpdir(), 'taskop-rejections-process-'));
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	const runProcess = async (task: string): Promise<ProcessResult> => new Promise((resolve) => {
		const srcUrl = pathToFileURL(path.resolve(import.meta.dirname, '../..') + path.sep).href;
		const env = { ...process.env, TASKOP_REJECTIONS_TEST: JSON.stringify({ srcUrl, directory, task }) };

		execFile(
			process.execPath,
			['--input-type=module', '--eval', ChildScript],
			{ cwd: path.resolve(import.meta.dirname, '../../..'), env, timeout: ChildTimeoutMs },
			(error, stdout, stderr) => {
				let exitCode: number | null = 0;

				if (error) {
					exitCode = typeof error.code === 'number' ? error.code : null;
				}

				resolve({ exitCode, stdout, stderr });
			},
		);
	});

	it('a command left without await that fails on its own still crashes the process', async () => {
		const { exitCode, stdout, stderr } = await runProcess('app:forget-failing');

		expect(exitCode).not.toBe(0);
		expect(stderr).toContain('broken');
		expect(stdout).not.toContain('listeners');
	});

	it('abandoned work: one warning in its own run; closing one session keeps the listener for the other', async () => {
		const { exitCode, stdout } = await runProcess('app:abandon-wait');

		expect(exitCode).toBe(0);
		expect(JSON.parse(stdout)).toEqual({ warnings: ['app:abandon-wait'], listeners: [1, 1, 0] });
	});
});
